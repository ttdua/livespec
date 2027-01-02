import { describe, expect, test } from "bun:test";
import { idOf, type CommitInfo } from "@livespec/contracts";
import { changeInfo, planOf, receiptOf, unitOf, verifyRun } from "../testing/builders.ts";
import { merged } from "../testing/evidence.ts";
import {
  checkFinish,
  decideFinish,
  decideStart,
  finishOutcome,
  startRefusal,
  type Ctx,
  type FinishFacts,
  type StartFacts,
} from "../../src/domain/evidence.ts";
import { deriveStatus } from "../../src/domain/status.ts";
import type { Receipt, Unit, UnitPlan, UnitsErrorCode } from "../../src/domain/unit.ts";

const lock = { at: new Date(0), phaseId: "plan", iteration: 1 };
const build = changeInfo({ phase: { id: "build", kind: "build", iteration: 1, checks: [] } });
const ctx: Ctx = {
  now: new Date(9),
  eventId: () => idOf("event", "e1"),
  actor: "agent",
};

function state(
  patch: {
    change?: StartFacts["change"];
    unit?: Unit | undefined;
    receipts?: readonly Receipt[];
    plan?: UnitPlan | undefined;
    depsDone?: boolean;
    clean?: boolean;
  } = {},
): StartFacts {
  const unit = "unit" in patch ? patch.unit : unitOf("form");
  const receipts = patch.receipts ?? [];
  const plan = "plan" in patch ? patch.plan : planOf({ lock });
  const depsDone = patch.depsDone ?? true;
  return {
    change: "change" in patch ? patch.change : build,
    unit,
    receipts,
    plan,
    depsDone,
    status: unit ? deriveStatus(unit, receipts, { locked: true, depsDone, budget: 5 }) : undefined,
    ...(patch.clean === undefined ? {} : { clean: patch.clean }),
  };
}
const form = unitOf("form");
const code = (r: { ok: boolean; error?: { code: string } }) => r.error?.code;

describe("start refusals in spec order", () => {
  const rows: [UnitsErrorCode, StartFacts][] = [
    ["change-not-found", state({ change: undefined })],
    ["not-started", state({ change: changeInfo({ stage: "not-started" }) })],
    ["change-closed", state({ change: changeInfo({ stage: "closed" }) })],
    ["change-paused", state({ change: changeInfo({ paused: true }) })],
    [
      "wrong-phase",
      state({
        change: changeInfo({ phase: { id: "review", kind: "review", iteration: 1, checks: [] } }),
      }),
    ],
    ["plan-not-locked", state({ plan: planOf() })],
    ["unit-not-found", state({ unit: undefined })],
    ["unit-dropped", state({ unit: { ...form, dropped: true } })],
    ["unit-done", state({ receipts: [merged(form, 1)] })],
    ["unit-running", state({ receipts: [receiptOf(form, { seq: 1 })] })],
    [
      "unit-stuck",
      state({
        receipts: [1, 2, 3, 4, 5].map((n) =>
          receiptOf(form, { seq: n, kind: "finish", outcome: "red", round: n }),
        ),
      }),
    ],
    ["unit-blocked", state({ depsDone: false })],
    ["dirty-worktree", state({ clean: false })],
  ];
  test.each(rows)("%s", (expected, facts) => {
    expect(startRefusal(facts)?.code).toBe(expected);
  });

  test("an earlier refusal wins over a later one", () => {
    expect(startRefusal(state({ plan: planOf(), depsDone: false, clean: false }))?.code).toBe(
      "plan-not-locked",
    );
  });
  test("a ready unit passes", () => expect(startRefusal(state())).toBeUndefined());
});

describe("decideStart", () => {
  const start = (run: ReturnType<typeof verifyRun>, facts = state()) =>
    decideStart({ ...facts, head: "h1", run }, ctx);

  test("Red start is recorded and bumps the version", () => {
    const r = start(verifyRun("red", { exitCode: 1 }));
    if (!r.ok) throw new Error("refused");
    expect(r.value.receipts[0]).toMatchObject({ kind: "start", seq: 1, sha: "h1", outcome: "red" });
    expect(r.value.plan?.version).toBe(2);
  });
  test("Green at start is refused and records nothing", () => {
    expect(code(start(verifyRun("green")))).toBe("green-at-start");
  });
  test("Restart after a red finish may start green", () => {
    const prior = [
      receiptOf(form, { seq: 1 }),
      receiptOf(form, { seq: 2, kind: "finish", outcome: "red", round: 1 }),
    ];
    const r = start(verifyRun("green"), state({ receipts: prior }));
    if (!r.ok) throw new Error("refused");
    expect(r.value.receipts[0]).toMatchObject({ seq: 3, outcome: "green" });
  });
  test("a new digest is a first start again", () => {
    const prior = [receiptOf(form, { seq: 1, digest: "old" })];
    expect(code(start(verifyRun("green"), state({ receipts: prior })))).toBe("green-at-start");
  });
  test("cannot-run is refused at start", () => {
    expect(code(start(verifyRun("cannot-run", { reason: "not-found" })))).toBe("verify-cannot-run");
    const afterRed = [
      receiptOf(form, { seq: 1 }),
      receiptOf(form, { seq: 2, kind: "finish", outcome: "red", round: 1 }),
    ];
    expect(code(start(verifyRun("cannot-run"), state({ receipts: afterRed })))).toBe(
      "verify-cannot-run",
    );
  });
  test("Start outside build", () => {
    const review = changeInfo({
      phase: { id: "review", kind: "review", iteration: 1, checks: [] },
    });
    expect(code(start(verifyRun("red"), state({ change: review })))).toBe("wrong-phase");
  });
});

const commit = (sha: string, value?: string, parents = ["p"]): CommitInfo => ({
  sha,
  message: "m",
  trailers: value === undefined ? [] : [{ key: "Livespec-Unit", value }],
  parents,
});
const OK = "add-login/form";
const running = [receiptOf(form, { seq: 1, sha: "s0" })];
function finishFacts(patch: Partial<FinishFacts> = {}): FinishFacts {
  return {
    ...state({ receipts: patch.receipts ?? running }),
    unitClean: true,
    changeClean: true,
    head: "h1",
    commits: [commit("aaaaaaa1", OK)],
    ...patch,
  };
}

describe("checkFinish refusals", () => {
  const rows: [string, FinishFacts][] = [
    ["change-not-found", finishFacts({ change: undefined })],
    ["wrong-phase", finishFacts({ change: changeInfo() })],
    ["plan-not-locked", finishFacts({ plan: planOf() })],
    ["unit-not-found", finishFacts({ unit: undefined })],
    ["unit-dropped", finishFacts({ unit: { ...form, dropped: true } })],
    [
      "unit-stuck",
      finishFacts({
        receipts: [1, 2, 3, 4, 5].map((n) =>
          receiptOf(form, { seq: n, kind: "finish", outcome: "red", round: n }),
        ),
      }),
    ],
    [
      "unit-not-running",
      finishFacts({ receipts: [], status: { status: "ready", reasons: [], round: 0, budget: 5 } }),
    ],
    ["dirty-worktree", finishFacts({ unitClean: false })],
    ["dirty-worktree", finishFacts({ changeClean: false })],
    ["no-commits", finishFacts({ head: "s0", commits: [] })],
    ["missing-trailer", finishFacts({ commits: [commit("aaaaaaa1")] })],
  ];
  test.each(rows)("%s", (expected, facts) => {
    expect(code(checkFinish(facts))).toBe(expected);
  });

  test("unit-not-running names the missing open round", () => {
    const receipts = [receiptOf(form, { seq: 1 }), merged(form, 2)];
    expect(checkFinish(finishFacts({ receipts }))).toMatchObject({
      error: { code: "unit-not-running", message: "the unit has no open round" },
    });
  });

  test("Missing trailer names the short sha and the expected trailer", () => {
    const r = checkFinish(
      finishFacts({ commits: [commit("aaaaaaa1", OK), commit("9f3e2a1c0ffee")] }),
    );
    expect(r).toMatchObject({
      ok: false,
      error: {
        code: "missing-trailer",
        details: { commits: [{ sha: "9f3e2a1" }], expected: "Livespec-Unit: add-login/form" },
      },
    });
  });
  test("trailer of another unit is reported with what was found", () => {
    const r = checkFinish(finishFacts({ commits: [commit("bbbbbbb1", "add-login/api")] }));
    expect(r).toMatchObject({
      error: { details: { commits: [{ sha: "bbbbbbb", found: "add-login/api" }] } },
    });
  });
  test("a merge-only range passes and lists no commits", () => {
    const r = checkFinish(finishFacts({ commits: [commit("mmmmmmm1", undefined, ["p", "q"])] }));
    expect(r).toEqual({ ok: true, value: { commits: [] } });
  });
  test("Merged-in commits are not the unit's: only own commits are listed", () => {
    const r = checkFinish(
      finishFacts({
        commits: [commit("own1", OK), commit("mrg1", undefined, ["p", "q"]), commit("own2", OK)],
      }),
    );
    expect(r).toEqual({ ok: true, value: { commits: ["own1", "own2"] } });
  });
});

describe("checkFinish without a new commit", () => {
  const envFailure = (patch: Partial<Receipt> = {}) =>
    receiptOf(form, {
      seq: 2,
      kind: "finish",
      round: 1,
      sha: "h1",
      run: verifyRun("green"),
      merge: { sha: "mrg" },
      changeRun: verifyRun("cannot-run"),
      ...patch,
    });
  const repeated = (last: Receipt) =>
    checkFinish(
      finishFacts({
        receipts: [
          receiptOf(form, { seq: 1, sha: "s0" }),
          last,
          receiptOf(form, { seq: 3, sha: "h1" }),
        ],
        head: "h1",
        commits: [],
      }),
    );

  test("Evidence repeated after an environment failure", () => {
    expect(repeated(envFailure())).toEqual({ ok: true, value: { commits: [] } });
  });
  const rows: [string, Partial<Receipt>][] = [
    ["red unit run", { run: verifyRun("red") }],
    ["merge conflict", { merge: { conflict: ["x.ts"] } }],
    ["red change run", { changeRun: verifyRun("red") }],
    ["another digest", { digest: "old" }],
    ["another head", { sha: "h0" }],
  ];
  test.each(rows)("%s is no-commits", (_name, patch) => {
    const { changeRun: _changeRun, merge: _merge, ...unitRunOnly } = envFailure();
    const last = "run" in patch ? unitRunOnly : envFailure();
    expect(code(repeated({ ...last, ...patch }))).toBe("no-commits");
  });
});

describe("checkFinish when nothing is left to fix", () => {
  const start = receiptOf(form, { seq: 1, sha: "s0" });
  const firstMerge = merged(form, 2, { sha: "h1" });
  const fixStart = receiptOf(form, { seq: 3, sha: "h1" });
  const fixRound = [start, firstMerge, fixStart];
  const noCommit = (patch: Partial<FinishFacts> = {}) =>
    checkFinish(finishFacts({ receipts: fixRound, head: "h1", commits: [], ...patch }));
  const accepted = { ok: true, value: { commits: [] } } as const;

  const rows: [string, Partial<FinishFacts>][] = [
    ["no finding is open", { review: { latestClean: true, openFindings: 0 } }],
    ["no review ran", {}],
    ["a review in progress without findings", { review: { latestClean: false, openFindings: 0 } }],
    [
      "a red round followed the merge",
      {
        receipts: [
          ...fixRound,
          receiptOf(form, { seq: 4, kind: "finish", round: 2, sha: "h2" }),
          receiptOf(form, { seq: 5, sha: "h2" }),
        ],
        head: "h2",
      },
    ],
  ];
  test.each(rows)("%s", (_name, patch) => {
    expect(noCommit(patch)).toEqual(accepted);
  });

  test("a finding is open", () => {
    expect(code(noCommit({ review: { latestClean: false, openFindings: 1 } }))).toBe("no-commits");
  });
  test("the merge was for another contract", () => {
    const receipts = [start, { ...firstMerge, digest: "old" }, fixStart];
    expect(code(noCommit({ receipts }))).toBe("no-commits");
  });
});

describe("finishOutcome", () => {
  const g = verifyRun("green");
  const r = verifyRun("red");
  test.each([
    ["red unit run", r, { sha: "m" }, g, "red"],
    ["conflict", g, { conflict: ["x.ts"] }, undefined, "red"],
    ["no merge", g, undefined, undefined, "red"],
    ["red change run", g, { sha: "m" }, r, "red"],
    ["all green", g, { sha: "m" }, g, "green"],
    ["merge skipped and green change run", g, { sha: "h", skipped: true as const }, g, "green"],
  ] as const)("%s → %s", (_n, unit, merge, change, expected) => {
    expect(finishOutcome(unit, merge, change)).toBe(expected);
  });
});

describe("decideFinish", () => {
  const results = (patch = {}) => ({
    head: "h1",
    commits: ["aaaaaaa1"],
    unitRun: verifyRun("green"),
    merge: { sha: "m" },
    changeRun: verifyRun("green"),
    ...patch,
  });
  const finish = (patch = {}, s = state({ receipts: running })) =>
    decideFinish({ ...s, ...results(patch) }, ctx);

  const fixRound = [
    receiptOf(form, { seq: 1, sha: "s0" }),
    merged(form, 2, { sha: "h1" }),
    receiptOf(form, { seq: 3, sha: "h1" }),
  ];
  const withoutCommit = (patch = {}, openFindings = 1) =>
    decideFinish(
      {
        ...state({ receipts: fixRound }),
        review: { latestClean: openFindings === 0, openFindings },
        ...results({ commits: [], merge: { sha: "h1", skipped: true }, ...patch }),
      },
      ctx,
    );

  test("a round that adds nothing is refused while a finding is open", () => {
    expect(withoutCommit()).toMatchObject({
      ok: false,
      error: {
        code: "no-commits",
        message: "the unit has no new commit and a finding of it is open",
      },
    });
  });
  test("a red round that adds nothing is refused while a finding is open", () => {
    const r = withoutCommit({
      unitRun: verifyRun("red"),
      merge: undefined,
      changeRun: undefined,
    });
    expect(code(r)).toBe("no-commits");
  });
  test("a unit run that could not run is refused before the missing commit", () => {
    const r = withoutCommit({
      unitRun: verifyRun("cannot-run", { reason: "not-found" }),
      merge: undefined,
      changeRun: undefined,
    });
    expect(code(r)).toBe("verify-cannot-run");
  });
  test("a round that merged something is recorded", () => {
    expect(withoutCommit({ merge: { sha: "m" } }).ok).toBe(true);
  });
  test("a round that adds nothing is recorded when no finding is open", () => {
    expect(withoutCommit({}, 0).ok).toBe(true);
  });

  test("records a green receipt, an attempt event and no follow-up", () => {
    const r = finish();
    if (!r.ok) throw new Error("refused");
    expect(r.value.receipts[0]).toMatchObject({
      kind: "finish",
      round: 1,
      outcome: "green",
      seq: 2,
    });
    expect(r.value.events[0]).toMatchObject({
      type: "unit.attempt-finished",
      payload: { round: 1, outcome: "green" },
    });
    expect(r.value.followUps).toEqual([]);
    expect(r.value.stuck).toBeUndefined();
  });
  test("a cannot-run unit run counts no round", () => {
    expect(code(finish({ unitRun: verifyRun("cannot-run", { reason: "not-found" }) }))).toBe(
      "verify-cannot-run",
    );
  });
  test("a cannot-run change run after the merge is a red round", () => {
    const r = finish({ changeRun: verifyRun("cannot-run") });
    if (!r.ok) throw new Error("refused");
    expect(r.value.receipts[0]).toMatchObject({ round: 1, outcome: "red", merge: { sha: "m" } });
  });
  test("the fifth red round raises Stuck once", () => {
    const four = [1, 2, 3, 4].map((n) =>
      receiptOf(form, { seq: n, kind: "finish", outcome: "red", round: n }),
    );
    const s = state({ receipts: [...four, receiptOf(form, { seq: 5 })] });
    const r = finish({ unitRun: verifyRun("red"), merge: undefined, changeRun: undefined }, s);
    if (!r.ok) throw new Error("refused");
    expect(r.value.receipts[0]?.round).toBe(5);
    expect(r.value.stuck).toEqual({ unitId: form.id, rounds: 5 });
    expect(r.value.followUps).toEqual([]);
  });
  test("Green last round raises no Stuck request", () => {
    const four = [1, 2, 3, 4].map((n) =>
      receiptOf(form, { seq: n, kind: "finish", outcome: "red", round: n }),
    );
    const r = finish({}, state({ receipts: [...four, receiptOf(form, { seq: 5 })] }));
    if (!r.ok) throw new Error("refused");
    expect(r.value.receipts[0]).toMatchObject({ round: 5, outcome: "green" });
    expect(r.value.stuck).toBeUndefined();
  });
  test("round restarts after budgetFrom", () => {
    const unit = { ...form, budgetFrom: 5 };
    const old = [1, 2, 3, 4, 5].map((n) =>
      receiptOf(unit, { seq: n, kind: "finish", outcome: "red", round: n }),
    );
    const s = state({ unit, receipts: [...old, receiptOf(unit, { seq: 6 })] });
    const r = finish({ unitRun: verifyRun("red") }, s);
    if (!r.ok) throw new Error("refused");
    expect(r.value.receipts[0]?.round).toBe(1);
  });
});
