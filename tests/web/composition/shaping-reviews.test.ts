import { Database } from "bun:sqlite";
import { afterEach, describe, expect, test } from "bun:test";
import { idOf, type RequestId, type SessionId, type ShapingId } from "@livespec/contracts";
import { InMemoryEventBus, ManualClock } from "@livespec/contracts/fakes";
import type { Scope } from "@livespec/di";
import { recordingLogger } from "@livespec/inputs/testing";
import type { RequestState } from "@livespec/requests";
import { manualTimers } from "@livespec/session-pool/testing";
import type { ShapingStage } from "@livespec/shapings";
import { proposalComments } from "@livespec/shapings/proposal";
import { transact } from "@livespec/store";
import { requestUnitDepsOf } from "../../../apps/web/src/lib/server/composition/request-unit-deps.ts";
import {
  shapingReviewsOf,
  type AppUnit,
} from "../../../apps/web/src/lib/server/composition/shapings-adapters.ts";
import {
  ChangesToken,
  ClockToken,
  EffectDispatcherToken,
  InputQueueToken,
  McpOriginToken,
  RequestsToken,
  ShapingsToken,
  StoreToken,
  ToolCallsToken,
  UserAnswersToken,
} from "../../../apps/web/src/lib/server/composition/tokens.ts";
import type { AppAdapters } from "../../../apps/web/src/lib/server/composition/wire.ts";
import {
  createWorld,
  mainSessionOf,
  openShaping,
  ScriptedAcpSessions,
  seedProject,
  shapingSessionsOf,
  until,
  wireSessions,
} from "../support/sessions.ts";
import { answerReview, reviewOf } from "./support/app-setup.ts";

const NOTES = "Split the cap into its own change";

const proposed = (base: string, over: Record<string, unknown> = {}) => ({
  base,
  intent: `Intent of ${base}`,
  scope: "api",
  outOfScope: "ui",
  ...over,
});
const BRIEF = { decisions: ["cap it"], changes: [proposed("per-ip-cap", { covers: [12] })] };
const CAP = { base: "per-ip-cap", priority: "normal", dependsOn: [], name: "per-ip-cap" };

const disposers: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const dispose of disposers.splice(0).toReversed()) await dispose();
});

/** The wired app with one open Shaping whose session has read its context. */
async function investigating(extra: Partial<AppAdapters> = {}) {
  const world = await createWorld();
  disposers.push(() => world.dispose());
  const port = new ScriptedAcpSessions();
  const bus = new InMemoryEventBus();
  const app = wireSessions(world, { agentSessions: port, bus, extra });
  disposers.push(() => app.dispose());
  const { projectId } = await seedProject(world, app, { command: "claude-agent-acp" });
  app.resolve(McpOriginToken).set("http://127.0.0.1:4321");
  const shapingId = await openShaping(app, projectId);
  await until(async () => (await shapingSessionsOf(app, shapingId)).length === 1, "session");
  const [session] = await shapingSessionsOf(app, shapingId);
  if (session === undefined) throw new Error("no session");
  await until(
    async () => (await inputsOf(app, session.id)).some((i) => i.state === "read"),
    "context read",
  );
  return { app, bus, port, projectId, shapingId, session: session.id, path: world.databasePath };
}
type World = Awaited<ReturnType<typeof investigating>>;

const inputsOf = (app: Scope, sessionId: SessionId) =>
  app.resolve(InputQueueToken).list({ sessionId });

async function submit({ app, shapingId }: World, brief: unknown = BRIEF) {
  const submitted = await app.resolve(ShapingsToken).submitBrief(shapingId, brief, "agent");
  if (!submitted.ok) throw new Error(submitted.error.code);
}

async function inReview(brief?: unknown): Promise<World> {
  const w = await investigating();
  await submit(w, brief);
  return w;
}

async function shapingOf(app: Scope, id: ShapingId) {
  const found = await app.resolve(ShapingsToken).get(id);
  if (!found.ok) throw new Error(found.error.code);
  return found.value;
}

async function requestOf(app: Scope, id: RequestId) {
  const found = await app.resolve(RequestsToken).get(id);
  if (!found.ok) throw new Error(found.error.code);
  return found.value;
}

/** Both sides of a review with the changes and the outbox, to compare before and after. */
async function stored({ app, projectId, shapingId }: World) {
  const requests = app.resolve(RequestsToken);
  const rows = await requests.listByItem(projectId, { kind: "shaping", shapingId });
  return {
    shaping: await shapingOf(app, shapingId),
    timeline: await app.resolve(ShapingsToken).timeline(shapingId),
    requests: await Promise.all(rows.map((row) => requestOf(app, row.id))),
    changes: await app.resolve(ChangesToken).listChanges(projectId),
    effects: await app.resolve(StoreToken).selectFrom("store_effects").selectAll().execute(),
  };
}

/** Runs `work` while the triggers `bodies` are in the store. */
async function withTriggers<T>(
  { path }: World,
  bodies: readonly string[],
  work: () => Promise<T>,
): Promise<T> {
  using db = new Database(path);
  db.run("pragma busy_timeout = 5000");
  bodies.forEach((body, i) => db.run(`create trigger test_trigger_${i} ${body}`));
  try {
    return await work();
  } finally {
    bodies.forEach((_, i) => db.run(`drop trigger test_trigger_${i}`));
  }
}

const refuseWritesOf = (table: string) =>
  ["insert", "update"].map(
    (write) => `before ${write} on ${table} begin select raise(abort, 'boom'); end`,
  );

const waitingOf = async ({ app, projectId }: World) =>
  (await app.resolve(RequestsToken).listWaiting(projectId)).map((row) => row.id);

describe("Shaping review wiring", () => {
  test("Submitted brief can be read as a request", async () => {
    const w = await investigating();
    const call = (name: string, args: unknown) =>
      w.app.resolve(ToolCallsToken).call(
        {
          sessionId: w.session,
          projectId: w.projectId,
          subject: { kind: "shaping", id: w.shapingId },
          role: "shaping",
          taskId: `shaping:${w.shapingId}`,
        },
        name,
        args,
      );
    const lists = { affected: [], constraints: [], openQuestions: [], dependsOn: [], tags: [] };
    const submitted = await call("submit_shaping_brief", {
      decisions: ["cap it"],
      changes: [proposed("per-ip-cap", { ...lists, covers: [12] })],
      amendments: [],
    });

    const review = await reviewOf(w.app, w.shapingId);
    expect(submitted).toMatchObject({ outcome: "ok", data: { round: 1, requestId: review.id } });
    expect(await waitingOf(w)).toEqual([review.id]);
    const cited = { kind: "shaping", id: w.shapingId, version: 1 } as const;
    expect(review).toMatchObject({
      kind: "shaping-review",
      subject: { kind: "shaping", shapingId: w.shapingId },
      state: { stage: "open" },
      content: { ifNotAnswered: { blocking: true, onLater: "The Shaping stays in review" } },
    });
    expect(review.asker).toBeUndefined();
    expect(review.evidence).toEqual([{ reference: cited, status: "current", currentVersion: 1 }]);
    expect(review.claims.map((c) => c.text)).toContain("Decision: cap it");
    expect(review.claims.map((c) => [c.support, c.evidence])).toEqual(
      review.claims.map(() => ["supported", [cited]]),
    );
    const read = await call("read_item", {
      reference: `ref:request/${review.id}@${review.version}`,
    });
    expect(read).toMatchObject({
      outcome: "ok",
      data: { status: "current", item: { title: review.content.ask, open: true } },
    });
  });

  test("Approving the review creates the changes", async () => {
    const w = await inReview();
    const { id } = await reviewOf(w.app, w.shapingId);
    const answered = await answerReview(w.app, w.shapingId, "approve");
    expect(answered).toMatchObject({ ok: true, value: { state: { stage: "answered" } } });

    const after = await stored(w);
    expect(after.shaping.state.stage).toBe("approved");
    expect(after.changes).toMatchObject([{ name: "per-ip-cap", shapingId: w.shapingId }]);
    expect(after.requests).toMatchObject([{ id, state: { stage: "answered" } }]);
    await w.app.resolve(EffectDispatcherToken).runDue();
    const inputs = await inputsOf(w.app, w.session);
    expect(inputs.filter((i) => i.class === "answer")).toEqual([]);
  });

  test("Refused approval leaves both open", async () => {
    const w = await investigating();
    const changes = w.app.resolve(ChangesToken);
    const created = await changes.create(
      { projectId: w.projectId, base: "add-login", context: { summary: "Login" } },
      "user",
    );
    if (!created.ok) throw new Error(created.error.code);
    const changeId = created.value.id;
    await submit(w, { ...BRIEF, amendments: [{ changeId, note: "also cover #12", covers: [12] }] });
    const started = await changes.start(changeId, "user");
    if (!started.ok) throw new Error(started.error.code);

    const refused = await answerReview(w.app, w.shapingId, "approve");

    expect(refused).toMatchObject({
      ok: false,
      error: {
        code: "shaping-refused",
        details: { code: "amend-not-allowed", details: { changeId } },
      },
    });
    if (refused.ok) throw new Error("expected a refusal");
    expect(refused.error.message).toBe("change add-login cannot be amended");
    expect((await reviewOf(w.app, w.shapingId)).state.stage).toBe("open");
    expect((await changes.listChanges(w.projectId)).map((c) => c.name)).toEqual(["add-login"]);
  });

  test("a refused second creation leaves no change", async () => {
    const w = await inReview({
      ...BRIEF,
      changes: [...BRIEF.changes, proposed("per-user-cap", { dependsOn: [{ proposed: 0 }] })],
    });
    const before = await stored(w);
    // No brief makes the changes service refuse only the second creation, so the first change
    // leaves the project once written, and the second then depends on a change it cannot find.
    const moveAway = `after insert on change_step
      begin update change set project_id = 'elsewhere' where id = new.change_id; end`;

    const refused = await withTriggers(w, [moveAway], () =>
      answerReview(w.app, w.shapingId, "approve"),
    );

    expect(refused).toMatchObject({
      ok: false,
      error: {
        code: "shaping-refused",
        details: {
          code: "change-refused",
          details: { step: "create:1", code: "dependency-not-found" },
        },
      },
    });
    expect(await stored(w)).toEqual(before);
    expect(await w.app.resolve(StoreToken).selectFrom("change").select("id").execute()).toEqual([]);
    expect((await reviewOf(w.app, w.shapingId)).state.stage).toBe("open");

    expect((await answerReview(w.app, w.shapingId, "approve")).ok).toBe(true);
    expect((await stored(w)).changes.map((c) => c.name).toSorted()).toEqual([
      "per-ip-cap",
      "per-user-cap",
    ]);
  });

  test("Request changes starts the next round", async () => {
    const w = await inReview();
    const first = await reviewOf(w.app, w.shapingId);
    expect((await answerReview(w.app, w.shapingId, { notes: NOTES })).ok).toBe(true);
    await w.app.resolve(EffectDispatcherToken).runDue();
    await submit(w);

    expect((await shapingOf(w.app, w.shapingId)).round).toBe(2);
    const answers = (await inputsOf(w.app, w.session)).filter((i) => i.class === "answer");
    expect(answers).toHaveLength(1);
    expect(answers[0]?.text).toContain(NOTES);
    expect((await requestOf(w.app, first.id)).state.stage).toBe("changes-requested");
    const second = await reviewOf(w.app, w.shapingId);
    expect(second.id).not.toBe(first.id);
    expect(await waitingOf(w)).toEqual([second.id]);
  });

  const limited = { decisions: ["cap it"], changes: [proposed("rate-limit", { covers: [12] })] };
  const asShown = {
    base: "rate-limit",
    priority: "normal",
    dependsOn: [],
    name: "rate-limit",
  } as const;
  const comment = { target: "proposed/rate-limit", text: "Per route, please" };

  test("Approval with edits in the app", async () => {
    const w = await inReview(limited);
    const { id, contentVersion } = await reviewOf(w.app, w.shapingId);
    const answered = await w.app.resolve(UserAnswersToken).answer(id, {
      optionId: "approve",
      notes: "Keep the X header",
      comments: [comment],
      proposal: [{ ...asShown, base: "request-limit", name: "request-limit" }],
      contentVersion,
    });
    expect(answered.ok).toBe(true);
    const changes = w.app.resolve(ChangesToken);
    const [change] = await changes.listChanges(w.projectId);
    if (change === undefined) throw new Error("no change");
    expect(change.name).toBe("request-limit");
    expect((await changes.start(change.id, "user")).ok).toBe(true);
    await until(async () => (await mainSessionOf(w.app, change.id)) !== undefined, "main session");
    const main = await mainSessionOf(w.app, change.id);
    if (main === undefined) throw new Error("no main session");
    await until(async () => (await inputsOf(w.app, main)).length > 0, "context input");
    const [context] = await inputsOf(w.app, main);
    expect(context?.text).toContain("Keep the X header");
    expect(context?.text).toContain("Comment: Per route, please");
  });

  test("Name taken during an approval", async () => {
    const w = await inReview(limited);
    const { id, contentVersion } = await reviewOf(w.app, w.shapingId);
    const changes = w.app.resolve(ChangesToken);
    const created = await changes.create(
      { projectId: w.projectId, base: "rate-limit", context: { summary: "Limit" } },
      "user",
    );
    expect(created.ok).toBe(true);
    const before = await stored(w);

    const stale = await w.app
      .resolve(UserAnswersToken)
      .answer(id, { optionId: "approve", proposal: [asShown], contentVersion });

    expect(stale).toMatchObject({
      ok: false,
      error: { code: "stale", details: { reason: "names" } },
    });
    expect(await stored(w)).toEqual(before);
    expect((await reviewOf(w.app, w.shapingId)).state.stage).toBe("open");
  });

  test("Words of requested changes reach the Shaping agent", async () => {
    const w = await inReview(limited);
    const { id, contentVersion } = await reviewOf(w.app, w.shapingId);
    const { brief } = await shapingOf(w.app, w.shapingId);
    if (brief === undefined) throw new Error("no brief");
    const edits = [{ base: "request-limit", priority: "normal", dependsOn: [] }] as const;
    const comments = [comment, ...proposalComments(brief, edits, (changeId) => changeId)];
    const requested = await w.app
      .resolve(UserAnswersToken)
      .requestChanges(id, { notes: NOTES, comments, contentVersion });
    expect(requested.ok).toBe(true);
    await w.app.resolve(EffectDispatcherToken).runDue();
    const answers = (await inputsOf(w.app, w.session)).filter((i) => i.class === "answer");
    expect(answers).toHaveLength(1);
    expect(answers[0]?.text).toContain(NOTES);
    expect(answers[0]?.text).toContain("Per route, please");
    expect(answers[0]?.text).toContain("Name: request-limit");
  });

  test("Source added during the review", async () => {
    const w = await inReview();
    const { id, contentVersion } = await reviewOf(w.app, w.shapingId);
    const added = await w.app
      .resolve(ShapingsToken)
      .addSources(
        w.shapingId,
        [{ kind: "issue", number: 13, version: "v1", title: "Per-key cap" }],
        "user",
      );
    expect(added.ok).toBe(true);

    const stale = await w.app
      .resolve(UserAnswersToken)
      .answer(id, { optionId: "approve", contentVersion });

    expect(!stale.ok && stale.error.code).toBe("stale");
    expect((await reviewOf(w.app, w.shapingId)).id).toBe(id);
    expect((await answerReview(w.app, w.shapingId, "approve")).ok).toBe(true);
    expect((await shapingOf(w.app, w.shapingId)).state.stage).toBe("approved");
  });

  test("Progress does not make the review stale", async () => {
    const w = await inReview();
    const { id, contentVersion } = await reviewOf(w.app, w.shapingId);
    const progress = await w.app
      .resolve(ShapingsToken)
      .recordProgress(w.shapingId, "surveyed the limiter", "agent");
    expect(progress.ok).toBe(true);
    const answered = await w.app
      .resolve(UserAnswersToken)
      .answer(id, { optionId: "approve", proposal: [CAP], contentVersion });
    expect(answered.ok).toBe(true);
    expect((await shapingOf(w.app, w.shapingId)).state.stage).toBe("approved");
  });

  test("Declining withdraws the review", async () => {
    const w = await inReview();
    const { id } = await reviewOf(w.app, w.shapingId);
    const declined = await w.app.resolve(ShapingsToken).decline(w.shapingId, "not needed", "user");
    expect(declined.ok).toBe(true);
    expect((await requestOf(w.app, id)).state).toMatchObject({
      stage: "withdrawn",
      reason: "not needed",
    });
    expect(await waitingOf(w)).toEqual([]);
    expect(w.bus.published.map((e) => e.type)).toContain("request.withdrawn");
  });

  test("declining keeps the Shaping's open question", async () => {
    const w = await investigating();
    const question = await w.app.resolve(RequestsToken).open({
      projectId: w.projectId,
      kind: "question",
      subject: { kind: "shaping", shapingId: w.shapingId },
      asker: w.session,
      content: {
        ask: "Per IP or per key?",
        whyNow: "It decides the scope",
        evidence: [{ kind: "shaping", id: w.shapingId, version: 1 }],
        options: [
          { id: "a", label: "IP", consequence: "Simple" },
          { id: "b", label: "Key", consequence: "Precise" },
        ],
        ifNotAnswered: { blocking: false, onLater: "The survey goes on" },
      },
    });
    if (!question.ok) throw new Error(question.error.code);
    await submit(w);
    const review = await reviewOf(w.app, w.shapingId);
    expect((await waitingOf(w)).toSorted()).toEqual([question.value.id, review.id].toSorted());

    const declined = await w.app.resolve(ShapingsToken).decline(w.shapingId, "not needed", "user");

    expect(declined.ok).toBe(true);
    expect(await waitingOf(w)).toEqual([question.value.id]);
    expect((await requestOf(w.app, review.id)).state.stage).toBe("withdrawn");
  });

  test("a declined Shaping whose review is not stored still ends", async () => {
    const w = await inReview();
    const { id } = await reviewOf(w.app, w.shapingId);
    const store = w.app.resolve(StoreToken);
    await store.deleteFrom("request_round").where("request_id", "=", id).execute();
    await store.deleteFrom("request").where("id", "=", id).execute();
    const declined = await w.app.resolve(ShapingsToken).decline(w.shapingId, "gone", "user");
    expect(declined.ok).toBe(true);
  });

  test("Failed session still gets the notes", async () => {
    const clock = new ManualClock(new Date("2026-12-20T10:00:00Z"));
    const timers = manualTimers();
    const w = await investigating({ clock, shapingSessionTimers: timers });
    await submit(w);
    w.port.emit(w.session, { kind: "exited", code: 1 });
    await until(() => timers.pending() === 1, "waiting replacement");
    const sessions = async () =>
      (await shapingSessionsOf(w.app, w.shapingId)).filter((s) => s.role === "shaping");
    expect(await sessions()).toMatchObject([{ id: w.session, state: "failed" }]);

    expect((await answerReview(w.app, w.shapingId, { notes: NOTES })).ok).toBe(true);
    await w.app.resolve(EffectDispatcherToken).runDue();
    clock.advance(10_000);
    timers.tick(10_000);

    await until(async () => (await sessions()).length === 2, "replacement");
    const replacing = (await sessions())[1]?.id ?? idOf("session", "none");
    await until(
      async () => (await inputsOf(w.app, replacing)).some((i) => i.text.includes(NOTES)),
      "notes at the replacing session",
    );
  });
});

test("a refused review request is logged by code and answered unavailable", async () => {
  const w = await investigating();
  const logger = recordingLogger();
  const reviews = shapingReviewsOf(requestUnitDepsOf(w.app), logger);
  const { value } = await transact(
    w.app.resolve(StoreToken),
    w.app.resolve(ClockToken),
    (unit: AppUnit) =>
      reviews.open(unit, {
        projectId: w.projectId,
        shapingId: w.shapingId,
        version: 1,
        round: 1,
        content: { ask: " ", whyNow: "SECRET-REASON", briefing: [] },
        key: "k",
      }),
  );
  expect(!value.ok && value.error.code).toBe("unavailable");
  expect(logger.logs).toMatchObject([
    { level: "warn", fields: { shapingId: w.shapingId, code: "incomplete-request" } },
  ]);
  expect(JSON.stringify(logger.logs)).not.toContain("SECRET");
  expect((await stored(w)).requests).toEqual([]);
});

type Action = {
  name: string;
  start(): Promise<World>;
  run(w: World): Promise<{ ok: boolean }>;
  /** What the action leaves once the store accepts its writes. */
  done: {
    stage: ShapingStage["stage"];
    round: number;
    requests: RequestState["stage"][];
    changes: number;
  };
};

const ACTIONS: readonly Action[] = [
  {
    name: "submitting a brief",
    start: () => investigating(),
    run: ({ app, shapingId }) => app.resolve(ShapingsToken).submitBrief(shapingId, BRIEF, "agent"),
    done: { stage: "active", round: 1, requests: ["open"], changes: 0 },
  },
  {
    name: "approving",
    start: () => inReview(),
    run: ({ app, shapingId }) => answerReview(app, shapingId, "approve"),
    done: { stage: "approved", round: 1, requests: ["answered"], changes: 1 },
  },
  {
    name: "requesting changes",
    start: () => inReview(),
    run: ({ app, shapingId }) => answerReview(app, shapingId, { notes: NOTES }),
    done: { stage: "active", round: 2, requests: ["changes-requested"], changes: 0 },
  },
  {
    name: "declining",
    start: () => inReview(),
    run: ({ app, shapingId }) => app.resolve(ShapingsToken).decline(shapingId, "no", "user"),
    done: { stage: "declined", round: 1, requests: ["withdrawn"], changes: 0 },
  },
];

const FAILURES = ACTIONS.flatMap((action) =>
  ["request", "shaping"].map((table) => ({ ...action, table })),
);

const WRITTEN_BY_THE_ACTION = /^(request|shaping|change)\./;

describe("A failure on either side leaves both unchanged", () => {
  test.each(FAILURES)("$name while writes of $table fail", async ({ table, start, run, done }) => {
    const w = await start();
    const before = await stored(w);
    const published = w.bus.published.length;

    await expect(withTriggers(w, refuseWritesOf(table), () => run(w))).rejects.toThrow("boom");

    expect(await stored(w)).toEqual(before);
    const types = w.bus.published.slice(published).map((e) => e.type);
    expect(types.filter((type) => WRITTEN_BY_THE_ACTION.test(type))).toEqual([]);

    expect((await run(w)).ok).toBe(true);
    const after = await stored(w);
    expect({
      stage: after.shaping.state.stage,
      round: after.shaping.round,
      requests: after.requests.map((r) => r.state.stage),
      changes: after.changes.length,
    }).toEqual(done);
  });
});
