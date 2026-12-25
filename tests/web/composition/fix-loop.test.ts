import { afterEach, describe, expect, test } from "bun:test";
import { idOf, type FindingId } from "@livespec/contracts";
import { changePath, unitPath } from "@livespec/repo-git";
import {
  ChangesToken,
  FixLoopToken,
  ProjectsToken,
  RequestsToken,
  ReviewsToken,
  SessionPoolToken,
  TimelinesToken,
  UnitsToken,
  UserAnswersToken,
} from "../../../apps/web/src/lib/server/composition/tokens.ts";
import { MODEL_ID, until } from "../support/sessions.ts";
import {
  BROAD_MODEL_ID,
  buildOf,
  dispatchForm,
  finishesOf,
  formOf,
  inputsOf,
  loopWorld,
  REPORT,
  reportRound,
  restartLoop,
  sessionStateOf,
  subagentsOf,
  taskOfRound,
  type LoopWorld,
} from "./support/loop-world.ts";
import { changeRefOf, commitForm } from "./support/units-world.ts";

let current: LoopWorld | undefined;
afterEach(async () => {
  await current?.dispose();
  current = undefined;
});

async function world(o: Parameters<typeof loopWorld>[0] = {}): Promise<LoopWorld> {
  current = await loopWorld(o);
  return current;
}

async function restarted(w: LoopWorld): Promise<LoopWorld> {
  current = await restartLoop(w);
  return current;
}

async function projectOf(w: LoopWorld) {
  const project = await w.app.resolve(ProjectsToken).get(w.projectId);
  if (!project.ok) throw new Error(project.error.code);
  return project.value;
}

/** Has the amendment of `form`'s Verify requested and approved. */
async function amendVerify(w: LoopWorld, verify: string) {
  const form = await formOf(w);
  const requested = await w.app.resolve(UnitsToken).requestAmendment(
    w.changeId,
    {
      op: "edit",
      unitName: "form",
      unit: "form",
      name: "form",
      reason: "narrower",
      contract: { ...form.contract, verify },
    },
    {},
  );
  if (!requested.ok) throw new Error(requested.error.code);
  await w.bus.publish([
    {
      id: idOf("event", "amendment-answered"),
      type: "request.answered",
      occurredAt: new Date(),
      projectId: w.projectId,
      payload: { requestId: requested.value.requestId, optionId: "approve" },
    },
  ]);
}

const buildState = async (w: LoopWorld) => (await buildOf(w))?.state;

/** Builds `form` green in round 1; returns its implementer. */
async function builtForm(w: LoopWorld) {
  await dispatchForm(w);
  await taskOfRound(w, 1);
  w.verify.outcome = "green";
  const implementer = await reportRound(w, 1);
  await until(async () => (await buildState(w))?.kind === "ended", "build ended");
  return implementer;
}

/** Opens a review of `form` with one `minor` finding and completes it. */
async function reopenForm(w: LoopWorld): Promise<FindingId> {
  const reviews = w.app.resolve(ReviewsToken);
  const opened = await reviews.openRound({
    changeId: w.changeId,
    subject: { kind: "unit", unitId: w.unitId },
    reviewerSession: idOf("session", "s-reviewer"),
  });
  if (!opened.ok) throw new Error(opened.error.code);
  const submitted = await reviews.submitFindings(opened.value.id, [
    {
      severity: "minor",
      category: "defect",
      title: "cap is not checked",
      location: { kind: "file", path: "src/form.ts" },
      evidence: "src/form.ts",
      fix: "check it",
    },
  ]);
  if (!submitted.ok) throw new Error(submitted.error.code);
  const completed = await reviews.completeReview(opened.value.id);
  if (!completed.ok) throw new Error(completed.error.code);
  const [finding] = submitted.value.accepted;
  if (finding === undefined) throw new Error("no finding");
  return finding.id;
}

async function rejectFinding(w: LoopWorld, findingId: FindingId): Promise<void> {
  const closed = await w.app
    .resolve(ReviewsToken)
    .closeFindings(w.changeId, [
      { findingId, disposition: "rejected", kind: "rejected", reason: "as designed" },
    ]);
  if (!closed.ok) throw new Error(closed.error.code);
}

/** Dispatches the reopened `form`, out of budget; returns the one waiting Stuck request. */
async function refusedAsStuck(w: LoopWorld) {
  const refused = await w.app.resolve(FixLoopToken).dispatchUnit(w.changeId, w.unitId);
  expect(refused).toMatchObject({ ok: false, error: { code: "unit-stuck" } });
  const waiting = await w.app.resolve(RequestsToken).listWaiting(w.projectId);
  const stuck = waiting.filter((r) => r.kind === "stuck").map((r) => r.id);
  const requestId = (await formOf(w)).stuckRequestId;
  if (requestId === undefined) throw new Error("form holds no Stuck request");
  expect(stuck).toEqual([requestId]);
  return requestId;
}

/** Builds `form` green, reopens it and starts the fix round; returns the finding to fix. */
async function fixingForm(w: LoopWorld): Promise<FindingId> {
  await builtForm(w);
  const findingId = await reopenForm(w);
  w.clock.advance(1000);
  await dispatchForm(w);
  await taskOfRound(w, 2);
  return findingId;
}

/** Reports the task of round 2 and ends the turn; commits nothing itself. */
async function reportAndEndTurn(w: LoopWorld): Promise<void> {
  const { taskId, sessionId } = await taskOfRound(w, 2);
  const reported = await w.app.resolve(FixLoopToken).submitReport(taskId, REPORT);
  if (!reported.ok) throw new Error(reported.error.code);
  w.port.finishTurn(sessionId);
}

/** Waits for the build to end and checks that round 2 ended green with a done unit. */
async function expectFixRoundDone(w: LoopWorld) {
  await until(async () => (await buildState(w))?.kind === "ended", "build ended");
  expect(await buildState(w)).toMatchObject({ kind: "ended", outcome: "green", round: 2 });
  const form = await formOf(w);
  expect(form.status).toBe("done");
  return form;
}

/** Checks that the last receipt has exactly one commit and that it is on the change branch. */
async function expectOneCommitMerged(w: LoopWorld, form: Awaited<ReturnType<typeof formOf>>) {
  const commits = form.receipts.at(-1)?.commits ?? [];
  expect(commits).toHaveLength(1);
  const { clonePath } = await projectOf(w);
  expect(await w.git.isAncestor(clonePath, commits[0]!, "livespec/per-ip-cap")).toEqual({
    ok: true,
    value: true,
  });
}

describe("Fix loop wiring", () => {
  test("Unit built through the app", async () => {
    const w = await world();
    const implementer = await builtForm(w);
    await until(
      async () => (await sessionStateOf(w.app, implementer)) === "resting",
      "implementer resting",
    );
    await until(async () => (await inputsOf(w, w.main, "signal")).length > 0, "main signal");
    expect((await formOf(w)).status).toBe("done");
    const signals = await inputsOf(w, w.main, "signal");
    expect(signals).toHaveLength(1);
    expect(signals[0]).toContain("form");
    await until(() => w.port.delivered(w.main).some((d) => d.text === signals[0]), "main woken");
  });

  test("The change dialog follows a unit the loop builds", async () => {
    const w = await world();
    const ref = { kind: "change", id: w.changeId } as const;
    const timelines = w.app.resolve(TimelinesToken);
    const steps = async () => {
      const view = await timelines.timeline(ref);
      if (!view.ok) throw new Error(view.error.code);
      return view.value.rows.flatMap((r) => r.units.flatMap((u) => u.steps));
    };
    const before = await timelines.version(ref);
    await dispatchForm(w);
    const { sessionId: implementer } = await taskOfRound(w, 1);
    expect(await timelines.version(ref)).not.toBe(before);
    expect(await steps()).toMatchObject([
      { name: "implement", outcome: "running", sessionId: implementer },
    ]);
    const session = { kind: "session", id: implementer } as const;
    expect((await timelines.item(session))?.title).toBe("implementer · form");
    const building = await timelines.version(ref);
    w.verify.outcome = "green";
    await reportRound(w, 1);
    await until(
      async () => (await sessionStateOf(w.app, implementer)) === "resting",
      "implementer resting",
    );
    expect(await timelines.version(ref)).not.toBe(building);
    expect(await steps()).toMatchObject([
      { name: "implement", outcome: "green", sessionId: implementer },
    ]);
    expect((await timelines.item(session))?.body).toMatchObject({
      state: "resting",
      canStop: false,
      held: false,
    });
  });

  test("Five rounds through the app", async () => {
    const w = await world();
    await dispatchForm(w);
    for (const round of [1, 2, 3, 4, 5]) await reportRound(w, round);
    await until(async () => (await buildState(w))?.kind === "ended", "build ended");
    const form = await formOf(w);
    expect(finishesOf(form.receipts)).toEqual([1, 2, 3, 4, 5].map((round) => [round, "red"]));
    expect(form.status).toBe("stuck");
    expect(await buildState(w)).toMatchObject({ kind: "ended", outcome: "stuck", round: 5 });
    const implementers = await subagentsOf(w, "implementer");
    expect(implementers.map((s) => s.model?.modelId)).toEqual([BROAD_MODEL_ID, MODEL_ID]);
    expect(implementers.at(-1)?.effort).toBe("max");
    const waiting = await w.app.resolve(RequestsToken).listWaiting(w.projectId);
    expect(waiting.map((r) => [r.kind, r.subject])).toEqual([
      ["stuck", { kind: "change", changeId: w.changeId, unitId: w.unitId }],
    ]);
  });

  test("Loop continues in a new container", async () => {
    const w = await world();
    await dispatchForm(w);
    const service = w.app.resolve(FixLoopToken);
    const dispose = service.dispose.bind(service);
    const stopping = Promise.withResolvers<void>();
    service.dispose = () => {
      const disposed = dispose();
      stopping.resolve();
      return disposed;
    };
    const recorded = Promise.withResolvers<void>();
    // The receipt is stored; the step that recorded it is held until the loop is being disposed.
    w.bus.subscribe("unit.attempt-finished", async () => {
      recorded.resolve();
      await stopping.promise;
    });
    const implementer = await reportRound(w, 1);
    await recorded.promise;
    await w.app.dispose();

    const next = await restarted(w);
    expect(finishesOf((await formOf(next)).receipts)).toEqual([[1, "red"]]);
    const { sessionId, tasks } = await taskOfRound(next, 2);
    await next.app.resolve(FixLoopToken).idle();
    expect(sessionId).toBe(implementer);
    expect(tasks).toHaveLength(1);
    expect(next.port.delivered(implementer)).toHaveLength(1);
    expect((await formOf(next)).receipts.map((r) => r.kind)).toEqual(["start", "finish", "start"]);
    expect(await subagentsOf(next, "implementer")).toHaveLength(1);
  });

  test("Stopped while finishing", async () => {
    const w = await world();
    await dispatchForm(w);
    await taskOfRound(w, 1);
    const running = Promise.withResolvers<void>();
    let cancelled = false;
    // Ends only when the disposal cancels it, as a long command does.
    w.verify.duringNextRun = async (signal) => {
      const aborted = Promise.withResolvers<void>();
      signal?.addEventListener("abort", () => aborted.resolve(), { once: true });
      running.resolve();
      await aborted.promise;
      cancelled = true;
    };
    await reportRound(w, 1);
    await running.promise;
    await w.app.dispose();
    expect(cancelled).toBe(true);

    w.verify.outcome = "green";
    const next = await restarted(w);
    await until(async () => (await buildState(next))?.kind === "ended", "build ended");
    expect(finishesOf((await formOf(next)).receipts)).toEqual([[1, "green"]]);
    expect(await buildState(next)).toMatchObject({ kind: "ended", outcome: "green", round: 1 });
  });

  test("An implementer that is still starting does not hold the disposal", async () => {
    const w = await world();
    w.port.holdStarts();
    const asked = Promise.withResolvers<void>();
    const pool = w.app.resolve(SessionPoolToken);
    const isQuiet = pool.isQuiet.bind(pool);
    pool.isQuiet = (s) => {
      asked.resolve();
      return isQuiet(s);
    };
    await dispatchForm(w);
    // The step now waits for the session's chain, which the agent start holds.
    await asked.promise;
    await until(async () => {
      const implementer = (await subagentsOf(w, "implementer")).at(0);
      return implementer !== undefined && w.port.isStarting(implementer.id);
    }, "implementer starting");
    await w.app.dispose();

    const next = await restarted(w);
    expect((await taskOfRound(next, 1)).tasks).toHaveLength(1);
  });

  test("Finding closed during its fix", async () => {
    const w = await world();
    const findingId = await fixingForm(w);
    await commitForm(w, "export const cap = 42;\n");
    const dir = unitPath({ ...(await changeRefOf(w)), unit: "form" });
    const committed = await w.git.status(dir);
    if (!committed.ok) throw new Error(committed.error.code);
    await rejectFinding(w, findingId);
    expect((await formOf(w)).status).toBe("running");

    // Any command of the change runs the cleanup, a refused start as well.
    await w.app.resolve(UnitsToken).start(w.unitId, {});

    const { clonePath } = await projectOf(w);
    expect(await w.git.resolveRef(clonePath, "livespec/per-ip-cap--form")).toEqual({
      ok: true,
      value: committed.value.head,
    });
  });

  test("Finding closed during the round", async () => {
    const w = await world();
    const findingId = await fixingForm(w);
    await commitForm(w, "export const cap = 42;\n");
    await rejectFinding(w, findingId);
    await reportAndEndTurn(w);

    await expectOneCommitMerged(w, await expectFixRoundDone(w));
  });

  test("Finding closed and nothing committed", async () => {
    const w = await world();
    const findingId = await fixingForm(w);
    await rejectFinding(w, findingId);
    const { sessionId } = await taskOfRound(w, 2);
    await reportAndEndTurn(w);

    const form = await expectFixRoundDone(w);
    expect(form.receipts.at(-1)).toMatchObject({ kind: "finish", commits: [] });
    // The tasks of rounds 1 and 2; anything sent back would be a third Input.
    expect(w.port.delivered(sessionId)).toHaveLength(2);
  });

  test("Halted build of a closed finding", async () => {
    const w = await world();
    const findingId = await fixingForm(w);
    await commitForm(w, "export const cap = 42;\n");
    const stopped = (await taskOfRound(w, 2)).sessionId;
    const closed = await w.app.resolve(SessionPoolToken).close(stopped);
    if (!closed.ok) throw new Error(closed.error.code);
    await until(async () => (await buildState(w))?.kind === "halted", "halted");
    expect(await buildState(w)).toMatchObject({ reason: "session-closed" });
    await rejectFinding(w, findingId);
    w.clock.advance(1000);
    await dispatchForm(w);
    await until(async () => (await taskOfRound(w, 2)).sessionId !== stopped, "new implementer");
    await reportAndEndTurn(w);

    const form = await expectFixRoundDone(w);
    expect(form.receipts.map((r) => r.kind)).toEqual(["start", "finish", "start", "finish"]);
    await expectOneCommitMerged(w, form);
  });

  test("Uncommitted work of a stopped implementer", async () => {
    const w = await world();
    await dispatchForm(w);
    await taskOfRound(w, 1);
    const dir = unitPath({ ...(await changeRefOf(w)), unit: "form" });
    await w.git.writeFile(dir, "src/form.ts", "half written");
    await amendVerify(w, "bun test src/other.test.ts");
    await until(async () => (await buildState(w))?.kind === "halted", "stopped");

    w.clock.advance(1000);
    await dispatchForm(w);
    await until(async () => (await buildState(w))?.kind === "halted", "halted");
    expect(await buildState(w)).toMatchObject({ reason: "dirty-worktree" });
    const named = async () =>
      (await inputsOf(w, w.main, "signal")).filter((text) => text.includes("dirty-worktree"));
    await until(async () => (await named()).length > 0, "main signal");
    expect((await named())[0]).toContain(`${dir} has uncommitted changes`);
    expect(await w.git.status(dir)).toMatchObject({ value: { changed: ["src/form.ts"] } });

    const committed = await w.git.commitAll(dir, {
      message: "keep the half",
      trailers: [{ key: "Livespec-Unit", value: "per-ip-cap/form" }],
    });
    if (!committed.ok) throw new Error(committed.error.code);
    w.clock.advance(1000);
    await dispatchForm(w);
    await until(async () => (await buildState(w))?.kind === "building", "building");
    await w.app.resolve(FixLoopToken).idle();
  });

  test("New finding after an ended stuck episode", async () => {
    const w = await world({ loops: { fix_rounds: 1 } });
    const requests = w.app.resolve(RequestsToken);
    await builtForm(w);
    const first = await reopenForm(w);
    const ended = await refusedAsStuck(w);
    await until(async () => (await inputsOf(w, w.main, "signal")).length > 0, "main signal");
    expect((await inputsOf(w, w.main, "signal")).join("\n")).not.toContain("Stuck request");

    await rejectFinding(w, first);
    const done = await formOf(w);
    expect(done.status).toBe("done");
    expect(done.stuckRequestId).toBeUndefined();
    expect(await requests.get(ended)).toMatchObject({
      value: { state: { stage: "withdrawn", reason: "the unit is no longer stuck" } },
    });

    await reopenForm(w);
    const second = await refusedAsStuck(w);
    expect(second).not.toBe(ended);

    const view = await requests.get(second);
    if (!view.ok) throw new Error(view.error.code);
    const answered = await w.app.resolve(UserAnswersToken).answer(second, {
      optionId: "continue",
      contentVersion: view.value.contentVersion,
    });
    expect(answered.ok).toBe(true);
    expect(await w.app.resolve(FixLoopToken).dispatchUnit(w.changeId, w.unitId)).toMatchObject({
      ok: true,
      value: { round: 1 },
    });
  });

  test("Review through the app", async () => {
    const w = await world({ reviewChecks: ["review-clean"] });
    await builtForm(w);
    const moved = await w.app.resolve(ChangesToken).nextPhase(w.changeId, "user");
    if (!moved.ok) throw new Error(moved.error.code);
    const reviews = w.app.resolve(ReviewsToken);
    const issues = () =>
      reviews.exitCheck.issues({
        change: { id: w.changeId },
        phase: { id: "review", kind: "review", checks: ["review-clean"] },
        iteration: 1,
      });
    expect(await issues()).not.toEqual([]);

    const dispatched = await w.app
      .resolve(FixLoopToken)
      .dispatchReviewer({ changeId: w.changeId, subject: { kind: "change" } });
    if (!dispatched.ok) throw new Error(dispatched.error.code);
    const { roundId, sessionId } = dispatched.value;
    await until(() => w.port.delivered(sessionId).length === 1, "review task");
    const [reviewer] = await subagentsOf(w, "reviewer");
    expect(reviewer).toMatchObject({ id: sessionId, cwd: changePath(await changeRefOf(w)) });
    const completed = await reviews.completeReview(roundId, "clean");
    if (!completed.ok) throw new Error(completed.error.code);

    await until(async () => (await sessionStateOf(w.app, sessionId)) === "closed", "closed");
    expect(await issues()).toEqual([]);
  });

  test("Review of an earlier phase is not the base", async () => {
    const w = await world();
    await builtForm(w);
    const reviews = w.app.resolve(ReviewsToken);
    const earlier = await reviews.openRound({
      changeId: w.changeId,
      subject: { kind: "change" },
      reviewerSession: idOf("session", "s-reviewer"),
    });
    if (!earlier.ok) throw new Error(earlier.error.code);
    const completed = await reviews.completeReview(earlier.value.id, "clean");
    if (!completed.ok) throw new Error(completed.error.code);
    const moved = await w.app.resolve(ChangesToken).nextPhase(w.changeId, "user");
    if (!moved.ok) throw new Error(moved.error.code);

    const dispatched = await w.app
      .resolve(FixLoopToken)
      .dispatchReviewer({ changeId: w.changeId, subject: { kind: "change" } });
    if (!dispatched.ok) throw new Error(dispatched.error.code);
    const { sessionId } = dispatched.value;
    await until(() => w.port.delivered(sessionId).length === 1, "review task");

    const { clonePath } = await projectOf(w);
    const base = await w.git.resolveRef(clonePath, "main");
    if (!base.ok) throw new Error(base.error.code);
    const head = earlier.value.headSha;
    expect(base.value).not.toBe(head);
    expect(w.port.delivered(sessionId)[0]?.text).toContain(`Diff range: ${base.value}..${head}`);
  });
});
