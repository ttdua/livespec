import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { idOf, type CommitInfo, type UnitId } from "@livespec/contracts";
import { CHANGE, verifyRun } from "../testing/builders.ts";
import type { VerifyTarget } from "../../src/server/ports.ts";
import { must, rawPlan, SESSION, setupUnits, type Harness } from "./test-support.ts";

const FORM: VerifyTarget = { kind: "unit", unit: "form" };
const red = verifyRun("red", { exitCode: 1 });
const green = verifyRun("green", { exitCode: 0 });
const TRAILER = "add-login/form";

const own = (sha: string, value = TRAILER): CommitInfo => ({
  sha,
  message: "m",
  trailers: [{ key: "Livespec-Unit", value }],
  parents: ["p"],
});
const bare = (sha: string): CommitInfo => ({ sha, message: "m", trailers: [], parents: ["p"] });
const mergeCommit = (sha: string): CommitInfo => ({
  sha,
  message: "Merge change branch",
  trailers: [],
  parents: ["p", "q"],
});

let h: Harness;

async function plan(...names: string[]): Promise<UnitId[]> {
  const view = must(await h.service.writePlan(CHANGE, rawPlan(...names), { actor: "agent" }));
  h.setPhase("build");
  return view.units.map((u) => u.id);
}

async function planAndLock(...names: string[]): Promise<UnitId[]> {
  const ids = await plan(...names);
  await h.service.lock(CHANGE);
  return ids;
}

/** Starts `unit` red at `head`. */
async function startAt(id: UnitId, head: string, unit = "form") {
  h.workspace.setHead(CHANGE, unit, head);
  h.verify.script({ kind: "unit", unit }, red);
  return must(await h.service.start(id, {}));
}

/** Moves the unit head to `head` with the given commits. */
function commitAt(head: string, commits: readonly CommitInfo[] = [own(head)], unit = "form") {
  h.workspace.setHead(CHANGE, unit, head);
  h.workspace.setCommits(CHANGE, unit, commits);
}

const unitRuns = () => h.verify.calls.filter((c) => c.kind === "run" && c.target?.kind === "unit");
const changeRuns = () =>
  h.verify.calls.filter((c) => c.kind === "run" && c.target?.kind === "change");
const statusOf = async (id: UnitId) =>
  (await h.service.listUnits(CHANGE)).units.find((u) => u.id === id);
const attempts = () =>
  h.bus.published.flatMap((e) => (e.type === "unit.attempt-finished" ? [e.payload] : []));
const finishReceipts = async () =>
  (await h.repo().receipts(CHANGE)).filter((r) => r.kind === "finish");

beforeEach(async () => {
  h = await setupUnits();
});
afterEach(async () => {
  await h.dispose();
});

describe("start", () => {
  test("Red start is recorded: open, status, then a Verify unit run", async () => {
    const [form] = await planAndLock("form");
    h.workspace.setHead(CHANGE, "form", "s0");
    h.verify.script(FORM, red);
    h.workspace.calls.length = 0;
    const receipt = must(await h.service.start(form!, { sessionId: SESSION }));
    expect(receipt).toMatchObject({
      kind: "start",
      sha: "s0",
      outcome: "red",
      run: { exitCode: 1 },
      sessionId: SESSION,
    });
    expect(h.workspace.calls).toEqual(["open form", "status form"]);
    expect(unitRuns()).toEqual([{ kind: "run", target: FORM, command: "bun test form.test.ts" }]);
    expect((await statusOf(form!))?.status).toBe("running");
  });

  test("an unknown unit id is unit-not-found", async () => {
    await planAndLock("form");
    const r = await h.service.start(idOf("unit", "nope"), {});
    expect(r).toMatchObject({ ok: false, error: { code: "unit-not-found" } });
    expect(h.verify.calls.filter((c) => c.kind === "run")).toEqual([]);
  });

  test("Missed event still locks: start locks an unlocked plan past plan", async () => {
    const [form] = await plan("form");
    expect((await h.repo().plan(CHANGE))?.lock).toBeUndefined();
    h.verify.script(FORM, red);
    must(await h.service.start(form!, {}));
    expect((await h.repo().plan(CHANGE))?.lock).toBeDefined();
    expect(await h.repo().receipts(CHANGE)).toHaveLength(1);
  });

  test("a dirty unit worktree is refused before Verify", async () => {
    const [form] = await planAndLock("form");
    h.workspace.setClean(CHANGE, "form", false);
    const r = await h.service.start(form!, {});
    expect(r).toMatchObject({ ok: false, error: { code: "dirty-worktree" } });
    expect(unitRuns()).toEqual([]);
  });

  test("cannot-run at start is refused and records nothing", async () => {
    const [form] = await planAndLock("form");
    h.verify.script(FORM, verifyRun("cannot-run", { reason: "not-found" }));
    const r = await h.service.start(form!, {});
    expect(r).toMatchObject({ ok: false, error: { code: "verify-cannot-run" } });
    expect(await h.repo().receipts(CHANGE)).toEqual([]);
  });

  test("a workspace failure is workspace-failed and records nothing", async () => {
    const [form] = await planAndLock("form");
    h.workspace.failWith("git broke");
    const r = await h.service.start(form!, {});
    expect(r).toMatchObject({ ok: false, error: { code: "workspace-failed" } });
    expect(await h.repo().receipts(CHANGE)).toEqual([]);
  });

  test("concurrent starts: one receipt, the other unit-running, Verify once", async () => {
    const [form] = await planAndLock("form");
    h.verify.script(FORM, red);
    const [a, b] = await Promise.all([h.service.start(form!, {}), h.service.start(form!, {})]);
    expect(a.ok).toBe(true);
    expect(b).toMatchObject({ ok: false, error: { code: "unit-running" } });
    expect(unitRuns()).toHaveLength(1);
    expect(await h.repo().receipts(CHANGE)).toHaveLength(1);
  });
});

describe("finish checks", () => {
  test("Finishing with uncommitted changes is refused: no Verify, no round", async () => {
    const [form] = await planAndLock("form");
    await startAt(form!, "s0");
    commitAt("h1");
    h.workspace.setClean(CHANGE, "form", false);
    const runs = unitRuns().length;
    const r = await h.service.finish(form!, {});
    expect(r).toMatchObject({ ok: false, error: { code: "dirty-worktree" } });
    expect(unitRuns()).toHaveLength(runs);
    expect(attempts()).toEqual([]);
    h.workspace.setClean(CHANGE, "form", true);
    h.verify.script(FORM, red);
    expect(must(await h.service.finish(form!, {})).round).toBe(1);
  });

  test("Missing trailer names the short sha and the expected trailer", async () => {
    const [form] = await planAndLock("form");
    await startAt(form!, "s0");
    commitAt("9f3e2a1c0ffee", [own("aaaaaaa1"), bare("9f3e2a1c0ffee")]);
    const runs = unitRuns().length;
    const r = await h.service.finish(form!, {});
    expect(r).toMatchObject({
      ok: false,
      error: {
        code: "missing-trailer",
        details: { commits: [{ sha: "9f3e2a1" }], expected: "Livespec-Unit: add-login/form" },
      },
    });
    expect(unitRuns()).toHaveLength(runs);
  });

  test("Merged-in commits are not the unit's", async () => {
    const [form] = await planAndLock("form");
    await startAt(form!, "s0");
    commitAt("own2", [own("own1"), mergeCommit("mrg1"), own("own2")]);
    h.verify.script(FORM, green);
    const receipt = must(await h.service.finish(form!, {}));
    expect(receipt.commits).toEqual(["own1", "own2"]);
  });

  test("Conflict resolved by a merge only", async () => {
    const [form] = await planAndLock("form");
    await startAt(form!, "s0");
    commitAt("h1");
    h.verify.script(FORM, green);
    h.workspace.setMerge(CHANGE, "form", { conflict: ["x.ts"] });
    expect(must(await h.service.finish(form!, {})).outcome).toBe("red");

    await startAt(form!, "h1");
    commitAt("h2", [mergeCommit("h2")]);
    h.verify.script(FORM, green);
    h.workspace.setMerge(CHANGE, "form", { sha: "merge-2" });
    const receipt = must(await h.service.finish(form!, {}));
    expect(receipt).toMatchObject({ outcome: "green", commits: [], merge: { sha: "merge-2" } });
    expect(h.workspace.calls.filter((c) => c === "merge form")).toHaveLength(2);
  });
});

describe("finish receipts and the unit merge", () => {
  test("Green finish merges the unit and removes its worktree", async () => {
    const [form] = await planAndLock("form");
    await startAt(form!, "s0");
    commitAt("h1");
    h.verify.script(FORM, green);
    const receipt = must(await h.service.finish(form!, { sessionId: SESSION }));
    expect(receipt).toMatchObject({
      kind: "finish",
      round: 1,
      outcome: "green",
      sha: "h1",
      commits: ["h1"],
      merge: { sha: "merge-sha" },
      changeRun: { outcome: "green" },
      sessionId: SESSION,
    });
    expect(h.workspace.calls).toContain("merge form");
    expect(h.workspace.calls.at(-1)).toBe("remove form");
    expect(changeRuns()).toHaveLength(1);
    expect((await statusOf(form!))?.status).toBe("done");
  });

  test("a done unit whose worktree removal failed is cleaned by the next start", async () => {
    const [form, api] = await planAndLock("form", "api");
    await startAt(form!, "s0");
    commitAt("h1");
    h.verify.script(FORM, green);
    const remove = h.workspace.remove.bind(h.workspace);
    h.workspace.remove = async () => {
      throw new Error("disk busy");
    };
    must(await h.service.finish(form!, {}));
    expect(h.logger.logs.some((l) => l.fields?.["code"] === "worktree-remove-failed")).toBe(true);
    h.workspace.remove = remove;
    h.workspace.calls.length = 0;
    await startAt(api!, "s1", "api");
    expect(h.workspace.calls).toContain("remove form");
  });

  test("a failing cleanup is logged with ids and never fails the start", async () => {
    const [form, api] = await planAndLock("form", "api");
    await startAt(form!, "s0");
    commitAt("h1");
    h.verify.script(FORM, green);
    must(await h.service.finish(form!, {}));
    h.workspace.remove = async () => {
      throw new Error("secret message");
    };
    await startAt(api!, "s1", "api");
    const warn = h.logger.logs.filter((l) => l.fields?.["code"] === "unit-worktree-cleanup-failed");
    expect(warn.length).toBeGreaterThan(0);
    expect(JSON.stringify(warn)).not.toContain("secret message");
  });

  test("Merge conflict is a red round and keeps the worktree", async () => {
    const [form] = await planAndLock("form");
    await startAt(form!, "s0");
    commitAt("h1");
    h.verify.script(FORM, green);
    h.workspace.setMerge(CHANGE, "form", { conflict: ["x.ts"] });
    const receipt = must(await h.service.finish(form!, {}));
    expect(receipt).toMatchObject({ outcome: "red", merge: { conflict: ["x.ts"] } });
    expect(receipt.changeRun).toBeUndefined();
    expect(h.workspace.calls).not.toContain("remove form");
  });

  test("Red finish attempts no merge", async () => {
    const [form] = await planAndLock("form");
    await startAt(form!, "s0");
    commitAt("h1");
    h.verify.script(FORM, red);
    const receipt = must(await h.service.finish(form!, {}));
    expect(receipt).toMatchObject({ outcome: "red", round: 1 });
    expect(receipt.merge).toBeUndefined();
    expect(h.workspace.calls).not.toContain("merge form");
    expect(changeRuns()).toEqual([]);
    expect((await statusOf(form!))?.status).not.toBe("done");
  });

  test("a red change run keeps the merge; the next finish with a new commit merges again", async () => {
    const [form] = await planAndLock("form");
    await startAt(form!, "s0");
    commitAt("h1");
    h.verify.script(FORM, green);
    h.verify.script({ kind: "change" }, red);
    h.workspace.setMerge(CHANGE, "form", { sha: "merge-1" });
    const first = must(await h.service.finish(form!, {}));
    expect(first).toMatchObject({ outcome: "red", merge: { sha: "merge-1" } });
    expect(h.workspace.calls).not.toContain("remove form");

    await startAt(form!, "h1");
    commitAt("h2");
    h.verify.script(FORM, green);
    h.verify.script({ kind: "change" }, green);
    h.workspace.setMerge(CHANGE, "form", { sha: "merge-2" });
    const second = must(await h.service.finish(form!, {}));
    expect(second).toMatchObject({ outcome: "green", round: 2, merge: { sha: "merge-2" } });
    expect(h.workspace.calls.filter((c) => c === "merge form")).toHaveLength(2);
  });

  test("a cannot-run change run after a merge is a red receipt", async () => {
    const [form] = await planAndLock("form");
    await startAt(form!, "s0");
    commitAt("h1");
    h.verify.script(FORM, green);
    h.verify.script({ kind: "change" }, verifyRun("cannot-run", { reason: "not-found" }));
    const receipt = must(await h.service.finish(form!, {}));
    expect(receipt).toMatchObject({
      outcome: "red",
      merge: { sha: "merge-sha" },
      changeRun: { outcome: "cannot-run" },
    });
  });

  test("after a crash between merge and record, the next green finish skips the merge", async () => {
    const [form] = await planAndLock("form");
    await startAt(form!, "s0");
    commitAt("h1");
    h.workspace.setAncestor("h1", true);
    h.verify.script(FORM, green);
    const receipt = must(await h.service.finish(form!, {}));
    expect(receipt).toMatchObject({ outcome: "green", merge: { sha: "h1", skipped: true } });
    expect(h.workspace.calls).not.toContain("merge form");
    expect((await statusOf(form!))?.status).toBe("done");
  });

  test("cannot-run at finish is refused, records nothing and counts no round", async () => {
    const [form] = await planAndLock("form");
    await startAt(form!, "s0");
    commitAt("h1");
    h.verify.script(FORM, verifyRun("cannot-run", { reason: "not-found" }));
    const r = await h.service.finish(form!, {});
    expect(r).toMatchObject({ ok: false, error: { code: "verify-cannot-run" } });
    expect(await finishReceipts()).toEqual([]);
    expect(attempts()).toEqual([]);
    h.verify.script(FORM, red);
    expect(must(await h.service.finish(form!, {})).round).toBe(1);
  });

  test("two units of one change finishing at once both record their receipts", async () => {
    const [form, api] = await planAndLock("form", "api");
    await startAt(form!, "s0", "form");
    await startAt(api!, "a0", "api");
    commitAt("h1", [own("h1")], "form");
    commitAt("a1", [own("a1", "add-login/api")], "api");
    h.verify.script(FORM, red);
    h.verify.script({ kind: "unit", unit: "api" }, red);
    const [a, b] = await Promise.all([h.service.finish(form!, {}), h.service.finish(api!, {})]);
    expect(a.ok && b.ok).toBe(true);
    const finishes = await finishReceipts();
    expect(finishes.map((r) => r.unitId).toSorted()).toEqual([form!, api!].toSorted());
  });
});

describe("attempt events and the budget", () => {
  test("Rounds numbered from 1", async () => {
    const [form] = await planAndLock("form");
    await startAt(form!, "s0");
    commitAt("h1");
    h.verify.script(FORM, red);
    must(await h.service.finish(form!, {}));
    await startAt(form!, "h1");
    commitAt("h2");
    h.verify.script(FORM, green);
    must(await h.service.finish(form!, {}));
    expect(attempts()).toEqual([
      { changeId: CHANGE, unitId: form!, round: 1, outcome: "red" },
      { changeId: CHANGE, unitId: form!, round: 2, outcome: "green" },
    ]);
  });

  /** Five red rounds: start and finish red at heads h1..h5. */
  async function fiveRedRounds(form: UnitId) {
    for (let n = 1; n <= 5; n++) {
      await startAt(form, `h${n - 1}`);
      commitAt(`h${n}`);
      h.verify.script(FORM, red);
      must(await h.service.finish(form, {}));
    }
  }

  test("Five red rounds raise Stuck once; a sixth start is unit-stuck", async () => {
    const [form] = await planAndLock("form");
    await fiveRedRounds(form!);
    expect(h.requests.stuck).toHaveLength(1);
    expect(h.requests.stuck[0]).toMatchObject({ unitId: form!, rounds: 5 });
    expect((await h.repo().unitById(form!))?.stuckRequestId).toBe(h.requests.stuck[0]!.id);
    expect((await statusOf(form!))?.status).toBe("stuck");
    const runs = unitRuns().length;
    expect(await h.service.start(form!, {})).toMatchObject({
      ok: false,
      error: { code: "unit-stuck" },
    });
    expect(await h.service.finish(form!, {})).toMatchObject({
      ok: false,
      error: { code: "unit-stuck" },
    });
    expect(unitRuns()).toHaveLength(runs);
    expect(h.requests.stuck).toHaveLength(1);
  });

  test("storing the Stuck request id is its own write", async () => {
    const [form] = await planAndLock("form");
    await fiveRedRounds(form!);
    const versions = h.unitsChanged();
    // writePlan, lock, then 5 × (start, finish), then the stored Stuck id.
    expect(versions).toHaveLength(2 + 10 + 1);
    expect(versions.at(-1)).toBe((await h.repo().plan(CHANGE))?.version);
  });

  test("a throwing PlanLimits on re-raise still yields unit-stuck and a warn log", async () => {
    const [form] = await planAndLock("form");
    h.requests.raiseStuck = async () => {
      throw new Error("down");
    };
    await fiveRedRounds(form!);
    // The cleanup and the start read the limits once each; the re-raise after the refusal throws.
    const of = h.limits.of.bind(h.limits);
    let reads = 0;
    h.limits.of = async (changeId) => {
      if ((reads += 1) > 2) throw new TypeError("limits down");
      return of(changeId);
    };
    expect(await h.service.start(form!, {})).toMatchObject({
      ok: false,
      error: { code: "unit-stuck" },
    });
    expect(h.logger.logs.at(-1)).toMatchObject({
      level: "warn",
      fields: { code: "stuck-reraise-failed", errorName: "TypeError" },
    });
  });

  test("a stuck unit without a stored Stuck id gets it raised again on a refused start", async () => {
    const [form] = await planAndLock("form");
    const raise = h.requests.raiseStuck.bind(h.requests);
    let crash = true;
    h.requests.raiseStuck = async (req) => {
      const id = await raise(req);
      if (crash) throw new Error("crashed after the raise");
      return id;
    };
    await fiveRedRounds(form!);
    expect((await h.repo().unitById(form!))?.stuckRequestId).toBeUndefined();
    crash = false;
    expect(await h.service.start(form!, {})).toMatchObject({
      ok: false,
      error: { code: "unit-stuck" },
    });
    expect(h.requests.stuck).toHaveLength(1);
    expect((await h.repo().unitById(form!))?.stuckRequestId).toBe(h.requests.stuck[0]!.id);
  });
});

describe("finish tracing", () => {
  test("Refused finish is traced: units.finish span with change.id, unit.id and error.code", async () => {
    const [form] = await planAndLock("form");
    await startAt(form!, "s0");
    commitAt("h1");
    h.workspace.setClean(CHANGE, "form", false);
    const r = await h.service.finish(form!, {});
    expect(r).toMatchObject({ ok: false, error: { code: "dirty-worktree" } });
    const spans = h.tracer.spans.filter((s) => s.name === "units.finish");
    expect(spans.at(-1)?.attributes).toEqual({
      "change.id": CHANGE,
      "unit.id": form!,
      "error.code": "dirty-worktree",
    });
  });
});
