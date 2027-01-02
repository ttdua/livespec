import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { idOf, type CommitInfo, type UnitId } from "@livespec/contracts";
import { sql } from "kysely";
import { CHANGE, rawUnit, verifyRun } from "../testing/builders.ts";
import { answerAmendment } from "../../src/server/amendments.ts";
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
  const { view } = must(await h.service.writePlan(CHANGE, rawPlan(...names), { actor: "agent" }));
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

/** Starts the unit at s0 and merges its commit h1 with a green finish. */
async function mergedAtH1(id: UnitId, unit = "form"): Promise<void> {
  await startAt(id, "s0", unit);
  commitAt("h1", [own("h1", `add-login/${unit}`)], unit);
  h.verify.script({ kind: "unit", unit }, green);
  must(await h.service.finish(id, {}));
}

/** Reopens the merged unit with one finding and starts its fix round at h1. */
async function reopenedAtH1(id: UnitId, unit = "form"): Promise<void> {
  h.reviews.set(CHANGE, new Map([[id, { latestClean: false, openFindings: 1 }]]));
  await startAt(id, "h1", unit);
  commitAt("h1", [], unit);
}

/** Merges the unit at h1, reopens it with one finding and starts its fix round at h1. */
async function fixStarted(id: UnitId, unit = "form"): Promise<void> {
  await mergedAtH1(id, unit);
  await reopenedAtH1(id, unit);
}

const closeFinding = (id: UnitId) =>
  h.reviews.set(CHANGE, new Map([[id, { latestClean: true, openFindings: 0 }]]));

/** Plans and locks `api` and a `form` that depends on it. */
async function planDependent(): Promise<UnitId[]> {
  const units = [
    rawUnit("api", { verify: "bun test api.test.ts" }),
    rawUnit("form", { verify: "bun test form.test.ts", depends: ["api"] }),
  ];
  const { view } = must(await h.service.writePlan(CHANGE, units, { actor: "agent" }));
  h.setPhase("build");
  await h.service.lock(CHANGE);
  return view.units.map((u) => u.id);
}

/** Runs `act` while the next Verify run in a `kind` worktree is in progress. */
function during(kind: VerifyTarget["kind"], act: () => unknown) {
  const run = h.verify.run.bind(h.verify);
  h.verify.run = async (req) => {
    const result = await run(req);
    if (req.target.kind === kind) {
      h.verify.run = run;
      await act();
    }
    return result;
  };
}

/** Approves an amendment that gives `form` a new Verify command. */
async function approveNewVerify() {
  const {
    name: _name,
    difficulty: _difficulty,
    ...contract
  } = rawUnit("form", { verify: "bun test form-v2.test.ts" });
  const edit = { op: "edit", unitName: "form", contract, reason: "the test moved" };
  const amendment = must(await h.service.requestAmendment(CHANGE, edit, {}));
  await answerAmendment(h.deps, amendment, "approve");
}

const openFinding = (id: UnitId) =>
  h.reviews.set(CHANGE, new Map([[id, { latestClean: false, openFindings: 1 }]]));
const budgetOf = (fixRounds: number) =>
  h.limits.set(CHANGE, { fixRounds, maxUnits: 8, maxCapabilities: 3 });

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

describe("start of a changed contract", () => {
  test.each([
    ["red", red],
    ["green", green],
  ])("Amendment approved during a start (%s)", async (_outcome, run) => {
    const [form] = await planAndLock("form");
    h.verify.script(FORM, run);
    during("unit", approveNewVerify);
    const r = await h.service.start(form!, {});
    expect(r).toMatchObject({ ok: false, error: { code: "unit-changed" } });
    expect(await h.repo().receipts(CHANGE)).toEqual([]);
    expect(await startAt(form!, "s1")).toMatchObject({ kind: "start", sha: "s1" });
    expect(unitRuns().at(-1)?.command).toBe("bun test form-v2.test.ts");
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

  test("Worktree with a submodule is kept", async () => {
    const [form] = await planAndLock("form");
    await startAt(form!, "s0");
    commitAt("h1");
    h.verify.script(FORM, green);
    h.workspace.remove = async () => {
      throw new Error("removeUnit failed: dirty");
    };
    expect(must(await h.service.finish(form!, {}))).toMatchObject({ outcome: "green", sha: "h1" });
    expect(await finishReceipts()).toMatchObject([{ unitId: form, outcome: "green", sha: "h1" }]);
    expect((await statusOf(form!))?.status).toBe("done");
    expect(h.logger.logs.filter((l) => l.level === "warn")).toEqual([
      {
        level: "warn",
        msg: "units worktree not removed",
        fields: { changeId: CHANGE, unitId: form!, code: "worktree-remove-failed" },
      },
    ]);
  });

  test("Finding closed during its fix", async () => {
    const [form, api] = await planAndLock("form", "api");
    await fixStarted(form!);
    commitAt("h2");
    closeFinding(form!);
    h.workspace.calls.length = 0;
    await startAt(api!, "s1", "api");
    expect((await statusOf(form!))?.status).toBe("running");
    expect(h.workspace.calls).not.toContain("remove form");
  });

  test("Leftover worktree is still removed", async () => {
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

  /** Red rounds 1..count: start and finish red at heads h1..h<count>. */
  async function redRounds(form: UnitId, count: number) {
    for (let n = 1; n <= count; n++) {
      await startAt(form, `h${n - 1}`);
      commitAt(`h${n}`);
      h.verify.script(FORM, red);
      must(await h.service.finish(form, {}));
    }
  }

  const fiveRedRounds = (form: UnitId) => redRounds(form, 5);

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

  test("Last round is stored with its Stuck request", async () => {
    const [form] = await planAndLock("form");
    await fiveRedRounds(form!);
    const versions = h.unitsChanged();
    // writePlan, lock, then 5 × (start, finish); the Stuck id is part of the fifth finish.
    expect(versions).toHaveLength(2 + 10);
    const version = (await h.repo().plan(CHANGE))!.version;
    expect(versions.at(-1)).toBe(version);
    expect(h.requests.stuck[0]).toMatchObject({ unitVersion: 1, unitName: "form" });
  });

  test("Failed Stuck request records no round", async () => {
    const [form] = await planAndLock("form");
    await redRounds(form!, 4);
    await startAt(form!, "h4");
    commitAt("h5");
    h.verify.script(FORM, red);
    const raise = h.requests.raiseStuck.bind(h.requests);
    h.requests.raiseStuck = async () => {
      throw new Error("down");
    };
    await expect(h.service.finish(form!, {})).rejects.toThrow("down");
    expect(await finishReceipts()).toHaveLength(4);
    expect((await statusOf(form!))?.status).toBe("running");
    expect(attempts()).toHaveLength(4);
    h.requests.raiseStuck = raise;
    expect(must(await h.service.finish(form!, {})).round).toBe(5);
    expect(h.requests.stuck).toHaveLength(1);
  });

  /** Green on the last round, then a finding: the unit is stuck and no request was raised. */
  async function lateFinding(form: UnitId) {
    await redRounds(form, 4);
    await startAt(form, "h4");
    commitAt("h5");
    h.verify.script(FORM, green);
    must(await h.service.finish(form, {}));
    h.reviews.set(CHANGE, new Map([[form, { latestClean: false, openFindings: 1 }]]));
  }

  const storedStuckId = async (id: UnitId) => (await h.repo().unitById(id))?.stuckRequestId;
  const unitStuck = { ok: false, error: { code: "unit-stuck" } };

  test("Finding after a green last round raises Stuck on the next start", async () => {
    const [form] = await planAndLock("form");
    await lateFinding(form!);
    expect(h.requests.stuck).toEqual([]);
    expect(await h.service.start(form!, {})).toMatchObject(unitStuck);
    expect(await h.service.start(form!, {})).toMatchObject(unitStuck);
    expect(h.requests.stuck).toHaveLength(1);
    expect(await storedStuckId(form!)).toBe(h.requests.stuck[0]!.id);
  });

  test("Missing Stuck request publishes once", async () => {
    const [form] = await planAndLock("form");
    await lateFinding(form!);
    const before = h.unitsChanged().length;
    await h.service.start(form!, {});
    expect(h.unitsChanged()).toHaveLength(before + 1);
    await h.service.start(form!, {});
    expect(h.unitsChanged()).toHaveLength(before + 1);
  });

  test("Failed raise keeps the refusal", async () => {
    const [form] = await planAndLock("form");
    await lateFinding(form!);
    const raise = h.requests.raiseStuck.bind(h.requests);
    h.requests.raiseStuck = async () => {
      throw new TypeError("down");
    };
    expect(await h.service.start(form!, {})).toMatchObject(unitStuck);
    expect(h.logger.logs.at(-1)).toMatchObject({
      level: "warn",
      fields: {
        changeId: CHANGE,
        unitId: form!,
        code: "stuck-raise-failed",
        errorName: "TypeError",
      },
    });
    h.requests.raiseStuck = raise;
    await h.service.start(form!, {});
    expect(await storedStuckId(form!)).toBe(h.requests.stuck[0]!.id);
  });

  test("The missing request and its id are stored together", async () => {
    const [form] = await planAndLock("form");
    await lateFinding(form!);
    await sql`create trigger fail_unit before insert on unit
      begin select raise(abort, 'boom'); end`.execute(h.store.db);
    expect(await h.service.start(form!, {})).toMatchObject(unitStuck);
    expect(h.requests.stuck).toEqual([]);
    expect(h.logger.logs.at(-1)).toMatchObject({ fields: { code: "stuck-raise-failed" } });
    await sql`drop trigger fail_unit`.execute(h.store.db);
    await h.service.start(form!, {});
    expect(h.requests.stuck).toHaveLength(1);
    expect(await storedStuckId(form!)).toBe(h.requests.stuck[0]!.id);
  });

  test("A refused finish publishes no attempt", async () => {
    const [form] = await planAndLock("form");
    await lateFinding(form!);
    const before = attempts();
    expect(await h.service.finish(form!, {})).toMatchObject(unitStuck);
    expect(attempts()).toEqual(before);
    expect(h.requests.stuck).toHaveLength(1);
    expect(await storedStuckId(form!)).toBe(h.requests.stuck[0]!.id);
  });
});

describe("finish of a changed contract", () => {
  test("Amendment approved during a finish", async () => {
    const [form] = await planAndLock("form");
    await startAt(form!, "s0");
    commitAt("h1");
    h.verify.script(FORM, green);
    during("unit", approveNewVerify);
    const r = await h.service.finish(form!, {});
    expect(r).toMatchObject({ ok: false, error: { code: "unit-changed" } });
    expect(unitRuns().at(-1)?.command).toBe("bun test form.test.ts");
    expect((await h.repo().unitById(form!))?.contract.verify).toBe("bun test form-v2.test.ts");
    expect(await finishReceipts()).toEqual([]);
    expect(attempts()).toEqual([]);
    expect(h.workspace.calls).not.toContain("remove form");
    expect((await statusOf(form!))?.status).not.toBe("done");
  });
});

describe("cancelled evidence commands", () => {
  const cancelled = { ok: false, error: { code: "cancelled" } };
  const cannotRun = verifyRun("cannot-run", { reason: "cancelled" });

  test("Cancelled after the merge", async () => {
    const [form] = await planAndLock("form");
    await startAt(form!, "s0");
    commitAt("h1");
    h.verify.script(FORM, green);
    h.verify.script({ kind: "change" }, cannotRun, green);
    const abort = new AbortController();
    during("change", () => abort.abort());
    expect(await h.service.finish(form!, { signal: abort.signal })).toMatchObject(cancelled);
    expect(h.workspace.calls).toContain("merge form");
    expect(await finishReceipts()).toEqual([]);
    expect(attempts()).toEqual([]);
    h.workspace.setAncestor("h1", true);
    expect(must(await h.service.finish(form!, {}))).toMatchObject({
      round: 1,
      outcome: "green",
      merge: { sha: "h1", skipped: true },
    });
    expect(await finishReceipts()).toHaveLength(1);
  });

  test.each([
    ["red", red],
    ["green", green],
  ])("a start cancelled during a %s run records nothing", async (_outcome, run) => {
    const [form] = await planAndLock("form");
    h.verify.script(FORM, run);
    const abort = new AbortController();
    during("unit", () => abort.abort());
    expect(await h.service.start(form!, { signal: abort.signal })).toMatchObject(cancelled);
    expect(await h.repo().receipts(CHANGE)).toEqual([]);
  });

  test.each([
    ["green", green],
    ["cannot-run", cannotRun],
  ])("a finish cancelled during a %s unit run merges nothing", async (_outcome, run) => {
    const [form] = await planAndLock("form");
    await startAt(form!, "s0");
    commitAt("h1");
    h.verify.script(FORM, run);
    const abort = new AbortController();
    during("unit", () => abort.abort());
    expect(await h.service.finish(form!, { signal: abort.signal })).toMatchObject(cancelled);
    expect(h.workspace.calls).not.toContain("merge form");
    expect(changeRuns()).toEqual([]);
    expect(await finishReceipts()).toEqual([]);
  });

  test("a finish cancelled on the last round counts no round and raises no Stuck", async () => {
    const [form] = await planAndLock("form");
    for (let n = 1; n <= 4; n++) {
      await startAt(form!, `h${n - 1}`);
      commitAt(`h${n}`);
      h.verify.script(FORM, red);
      must(await h.service.finish(form!, {}));
    }
    await startAt(form!, "h4");
    commitAt("h5");
    h.verify.script(FORM, red);
    const abort = new AbortController();
    during("unit", () => abort.abort());
    expect(await h.service.finish(form!, { signal: abort.signal })).toMatchObject(cancelled);
    expect(await finishReceipts()).toHaveLength(4);
    expect(h.requests.stuck).toEqual([]);
    expect((await statusOf(form!))?.status).toBe("running");
  });
});

describe("finish repeated without a new commit", () => {
  const cannotRun = verifyRun("cannot-run", { reason: "not-found" });
  const noCommits = { ok: false, error: { code: "no-commits" } };

  /** A red finish of head `h1`, merged unless the unit run fails, then a restart at `head`. */
  async function restartAfterRed(form: UnitId, unitRun: typeof red, head: string) {
    await startAt(form, "s0");
    commitAt("h1");
    h.verify.script(FORM, unitRun);
    h.verify.script({ kind: "change" }, cannotRun);
    expect(must(await h.service.finish(form, {})).outcome).toBe("red");
    await startAt(form, head);
    commitAt(head, []);
    h.verify.script(FORM, green);
    h.verify.script({ kind: "change" }, green);
    h.workspace.setAncestor("h1", true);
  }

  test("Evidence repeated after an environment failure", async () => {
    const [form] = await planAndLock("form");
    await restartAfterRed(form!, green, "h1");
    const receipt = must(await h.service.finish(form!, {}));
    expect(receipt).toMatchObject({ outcome: "green", sha: "h1", commits: [], round: 2 });
    expect((await statusOf(form!))?.status).toBe("done");
  });

  test("a finish red in the unit run still needs a commit", async () => {
    const [form] = await planAndLock("form");
    await restartAfterRed(form!, red, "h1");
    expect(await h.service.finish(form!, {})).toMatchObject(noCommits);
  });

  test("a head that moved since that finish still needs a commit", async () => {
    const [form] = await planAndLock("form");
    await restartAfterRed(form!, green, "h2");
    expect(await h.service.finish(form!, {})).toMatchObject(noCommits);
  });
});

describe("finding opened during a finish", () => {
  const noCommits = { ok: false, error: { code: "no-commits" } };
  const unitStuck = { ok: false, error: { code: "unit-stuck" } };
  const storedStuckId = async (id: UnitId) => (await h.repo().unitById(id))?.stuckRequestId;

  /** A fix round of `form` without a commit whose finding is closed before `finish`. */
  async function closedWithoutCommit(): Promise<UnitId> {
    const [form] = await planAndLock("form");
    await fixStarted(form!);
    closeFinding(form!);
    h.workspace.setAncestor("h1", true);
    return form!;
  }

  async function expectRoundNotRecorded(form: UnitId) {
    expect(await h.service.finish(form, {})).toMatchObject(noCommits);
    expect(await finishReceipts()).toHaveLength(1);
    expect(attempts()).toHaveLength(1);
    expect((await statusOf(form))?.status).toBe("running");
  }

  /** A fix round with commit h2 whose finding is closed, then reopened while Verify runs. */
  async function finishWithCommit(form: UnitId) {
    await fixStarted(form);
    commitAt("h2");
    closeFinding(form);
    h.verify.script(FORM, green);
    during("change", () => openFinding(form));
    return must(await h.service.finish(form, {}));
  }

  test("Round without a commit", async () => {
    const form = await closedWithoutCommit();
    h.verify.script(FORM, green);
    during("change", () => openFinding(form));
    await expectRoundNotRecorded(form);
  });

  test("a red round without a commit", async () => {
    const form = await closedWithoutCommit();
    h.verify.script(FORM, red);
    during("unit", () => openFinding(form));
    await expectRoundNotRecorded(form);
  });

  test("Round with a commit", async () => {
    const [form] = await planAndLock("form");
    expect(await finishWithCommit(form!)).toMatchObject({ round: 2, outcome: "green" });
    expect((await statusOf(form!))?.status).toBe("reopened");
  });

  test("Last round with a commit", async () => {
    const [form] = await planAndLock("form");
    budgetOf(2);
    expect(await finishWithCommit(form!)).toMatchObject({ round: 2, outcome: "green" });
    expect(h.requests.stuck).toEqual([]);
    expect(await h.service.start(form!, {})).toMatchObject(unitStuck);
    expect(await h.service.start(form!, {})).toMatchObject(unitStuck);
    expect(h.requests.stuck).toHaveLength(1);
  });

  test("Earlier commit merged without a new one", async () => {
    const [form] = await planAndLock("form");
    await fixStarted(form!);
    commitAt("h2");
    h.verify.script(FORM, red);
    must(await h.service.finish(form!, {}));
    await startAt(form!, "h2");
    closeFinding(form!);
    commitAt("h2", []);
    h.verify.script(FORM, green);
    during("change", () => openFinding(form!));
    const receipt = must(await h.service.finish(form!, {}));
    expect(receipt).toMatchObject({ round: 3, commits: [], merge: { sha: "merge-sha" } });
    expect((await statusOf(form!))?.status).toBe("reopened");
  });

  test("Green last round with its finding still open", async () => {
    const [form] = await planAndLock("form");
    budgetOf(2);
    await fixStarted(form!);
    commitAt("h2");
    h.verify.script(FORM, green);
    must(await h.service.finish(form!, {}));
    expect((await statusOf(form!))?.status).toBe("stuck");
    expect(h.requests.stuck).toEqual([]);
    closeFinding(form!);
    expect((await statusOf(form!))?.status).toBe("done");
  });

  test("Contract changed after a green last round", async () => {
    const [form] = await planAndLock("form");
    budgetOf(1);
    await mergedAtH1(form!);
    await approveNewVerify();
    expect(await h.service.start(form!, {})).toMatchObject(unitStuck);
    expect(await h.service.start(form!, {})).toMatchObject(unitStuck);
    expect(h.requests.stuck).toHaveLength(1);
    expect(await storedStuckId(form!)).toBe(h.requests.stuck[0]!.id);
  });

  test("an unreadable review keeps the refusal of a finish", async () => {
    const [form] = await planAndLock("form");
    await startAt(form!, "s0");
    commitAt("h1");
    h.workspace.setClean(CHANGE, "form", false);
    const status = h.workspace.status.bind(h.workspace);
    h.workspace.status = async (changeId, unitName) => {
      h.reviews.ofChange = async () => {
        throw new Error("reviews are down");
      };
      return status(changeId, unitName);
    };
    const r = await h.service.finish(form!, {});
    expect(r).toMatchObject({ ok: false, error: { code: "dirty-worktree" } });
  });
});

describe("finish of a round whose finding was closed", () => {
  const unitDone = async (id: UnitId) => (await statusOf(id))?.status === "done";
  const mergesOfForm = () => h.workspace.calls.filter((c) => c === "merge form");

  test("Commit finished after its finding was closed", async () => {
    const [form] = await planAndLock("form");
    await fixStarted(form!);
    commitAt("h2");
    closeFinding(form!);
    h.verify.script(FORM, green);
    const receipt = must(await h.service.finish(form!, {}));
    expect(receipt).toMatchObject({ round: 2, outcome: "green", commits: ["h2"] });
    expect(mergesOfForm()).toHaveLength(2);
    expect(await unitDone(form!)).toBe(true);
  });

  test("Round without a commit after its finding was closed", async () => {
    const [form] = await planAndLock("form");
    await fixStarted(form!);
    closeFinding(form!);
    h.workspace.setAncestor("h1", true);
    h.verify.script(FORM, green);
    const receipt = must(await h.service.finish(form!, {}));
    expect(receipt).toMatchObject({
      round: 2,
      outcome: "green",
      commits: [],
      merge: { sha: "h1", skipped: true },
    });
    expect(await unitDone(form!)).toBe(true);
  });

  test("Red round without a commit", async () => {
    const [form] = await planAndLock("form");
    await fixStarted(form!);
    closeFinding(form!);
    h.workspace.setAncestor("h1", true);
    h.verify.script(FORM, red);
    const receipt = must(await h.service.finish(form!, {}));
    expect(receipt).toMatchObject({ round: 2, outcome: "red" });
    expect(await unitDone(form!)).toBe(false);
  });

  test("Commit of an earlier red round", async () => {
    const [form] = await planAndLock("form");
    await fixStarted(form!);
    commitAt("h2");
    h.verify.script(FORM, red);
    expect(must(await h.service.finish(form!, {}))).toMatchObject({ round: 2, outcome: "red" });
    await startAt(form!, "h2");
    closeFinding(form!);
    commitAt("h2", []);
    h.verify.script(FORM, green);
    const receipt = must(await h.service.finish(form!, {}));
    expect(receipt).toMatchObject({
      round: 3,
      outcome: "green",
      commits: [],
      merge: { sha: "merge-sha" },
    });
    expect(mergesOfForm()).toHaveLength(2);
    expect(await unitDone(form!)).toBe(true);
  });

  test("No commit while a finding is open", async () => {
    const [form] = await planAndLock("form");
    await fixStarted(form!);
    const runs = unitRuns().length;
    const published = attempts().length;
    const r = await h.service.finish(form!, {});
    expect(r).toMatchObject({ ok: false, error: { code: "no-commits" } });
    expect(unitRuns()).toHaveLength(runs);
    expect(attempts()).toHaveLength(published);
  });

  test("Finding closed while its fix runs", async () => {
    const [api, form] = await planDependent();
    await fixStarted(api!, "api");
    closeFinding(api!);
    expect((await statusOf(api!))?.status).toBe("running");
    expect(await h.service.start(form!, {})).toMatchObject({
      ok: false,
      error: { code: "unit-blocked" },
    });
    const issues = await h.service.exitIssues({
      changeId: CHANGE,
      phase: { id: "build", kind: "build", checks: [] },
      iteration: 1,
    });
    expect(issues).toContainEqual(expect.objectContaining({ code: "unit-not-done", subject: api }));
  });

  test("Dependent unit that already started", async () => {
    const [api, form] = await planDependent();
    await mergedAtH1(api!, "api");
    await startAt(form!, "f0");
    await reopenedAtH1(api!, "api");
    closeFinding(api!);
    expect((await statusOf(form!))?.status).toBe("running");
    commitAt("f1");
    h.verify.script(FORM, green);
    expect(must(await h.service.finish(form!, {})).outcome).toBe("green");
  });

  test("Contract changed back during a round", async () => {
    const [form, api] = await planAndLock("form", "api");
    await mergedAtH1(form!);
    const original = (await h.repo().unitById(form!))!;
    await h.repo().putUnits([{ ...original, digest: "other" }]);
    await startAt(form!, "h1");
    await h.repo().putUnits([original]);
    h.workspace.calls.length = 0;
    await startAt(api!, "s1", "api");
    expect((await statusOf(form!))?.status).toBe("done");
    expect(h.workspace.calls).not.toContain("remove form");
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
