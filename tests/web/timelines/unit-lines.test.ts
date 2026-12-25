import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import {
  changeRows,
  type TimelineRow,
} from "../../../apps/web/src/lib/features/timelines/domain.ts";
import {
  abandoned,
  at,
  attemptOf,
  back,
  enter,
  factsOf,
  findingOf,
  fixed,
  receipt,
  roundOf,
  sessionOf,
  started,
  stepsOf,
  unitOf,
  unitSubject,
} from "./support.ts";

const build = stepsOf(["created"], enter("build"));
const row = (rows: readonly TimelineRow[], title: string) => rows.find((r) => r.title === title);
const green = { outcome: "green" } as const;

test("Unit line expands to its steps", () => {
  const session = idOf("session", "impl");
  const unit = unitOf("u1", "client-ip", {
    status: "done",
    receipts: [
      receipt("start", 1, 3, { sessionId: session }),
      receipt("finish", 2, 4),
      receipt("start", 3, 5),
      receipt("finish", 4, 6, green),
      receipt("start", 5, 8),
      receipt("finish", 6, 9, green),
    ],
  });
  const subject = unitSubject("u1");
  const rounds = [
    roundOf("r1", 7, { subject, findings: [findingOf("f1", { disposition: fixed })] }),
    roundOf("r2", 10, { subject, number: 2 }),
  ];
  const line = row(changeRows(factsOf(started("build"), build, { units: [unit], rounds })), "Build")
    ?.units[0];
  expect(line?.steps.map((s) => [s.key, s.name, s.outcome])).toEqual([
    ["u~u1~1", "implement", "red"],
    ["u~u1~3", "retry", "green"],
    ["v~r1", "review", "findings"],
    ["u~u1~5", "fix", "green"],
    ["v~r2", "re-review", "clean"],
  ]);
  expect(line?.steps[0]).toMatchObject({
    sessionId: "impl",
    at: at(3).toISOString(),
    final: true,
  });
  expect(line?.steps[2]?.sessionId).toBe("s-r1");
});

test("Two personas review a unit", () => {
  const subject = unitSubject("u1");
  const rounds = [
    roundOf("r1", 3, { subject, persona: "security" }),
    roundOf("r2", 4, { subject, persona: "ui" }),
    roundOf("r3", 5, { subject, persona: "ui", state: "open" }),
  ];
  const units = [unitOf("u1", "client-ip")];
  const line = row(changeRows(factsOf(started("build"), build, { units, rounds })), "Build")
    ?.units[0];
  expect(line?.steps.map((s) => [s.name, s.persona, s.outcome, s.final])).toEqual([
    ["review", "security", "clean", true],
    ["review", "ui", "clean", true],
    ["re-review", "ui", "running", false],
  ]);
});

test("Steps stay with their build iteration", () => {
  const steps = stepsOf(enter("build"), back("plan", 2, "split"), enter("build", 2));
  const unit = unitOf("u1", "client-ip", {
    status: "running",
    receipts: [
      receipt("start", 1, 1.2),
      receipt("finish", 2, 1.4, green),
      receipt("start", 3, 3.5),
    ],
  });
  const rows = changeRows(factsOf(started("build", 2), steps, { units: [unit] }));
  const keys = (title: string) =>
    row(rows, title)?.units.flatMap((u) => u.steps.map((s) => [s.key, s.name, s.outcome]));
  expect(keys("Build")).toEqual([["u~u1~1", "implement", "green"]]);
  expect(keys("Plan (2)")).toEqual([]);
  expect(keys("Build (2)")).toEqual([["u~u1~3", "fix", "running"]]);
});

test("Blocked unit is listed", () => {
  const units = [
    unitOf("u2", "form", {
      position: 2,
      status: "blocked",
      reasons: ["dependency-not-done"],
      contract: { depends: ["api", "schema"] },
    }),
    unitOf("u1", "api", { status: "running", receipts: [receipt("start", 1, 3)] }),
    unitOf("u3", "schema", { position: 3, status: "done", receipts: [receipt("start", 1, 3)] }),
  ];
  const lines = row(changeRows(factsOf(started("build"), build, { units })), "Build")?.units;
  expect(lines?.map((u) => [u.name, u.status, u.waitsFor])).toEqual([
    ["api", "running", []],
    ["form", "blocked", ["api"]],
    ["schema", "done", []],
  ]);
});

test("only the current build row lists units without steps", () => {
  const steps = stepsOf(enter("build"), enter("review"));
  const facts = factsOf(started("review"), steps, { units: [unitOf("u1", "api")] });
  expect(changeRows(facts).map((r) => r.units)).toEqual([[], []]);
});

test("dropped unit is marked", () => {
  const unit = unitOf("u1", "api", { dropped: true, receipts: [receipt("start", 1, 3)] });
  const line = row(changeRows(factsOf(started("build"), build, { units: [unit] })), "Build")
    ?.units[0];
  expect(line?.status).toBe("dropped");
  expect(line?.steps[0]?.outcome).toBe("stopped");
});

test("only the current phase row shows the present state of a unit", () => {
  const steps = stepsOf(enter("build"), back("plan", 2, "split"), enter("build", 2));
  const receipts = [receipt("start", 1, 1.2), receipt("finish", 2, 1.4)];
  const units = [
    unitOf("u1", "form", { status: "blocked", contract: { depends: ["api"] }, receipts }),
    unitOf("u2", "old", { position: 2, dropped: true, receipts }),
    unitOf("u3", "api", { position: 3 }),
  ];
  const states = (state: Parameters<typeof factsOf>[0]) =>
    changeRows(factsOf(state, steps, { units })).map((r) =>
      r.units.map((u) => [u.name, u.status, u.waitsFor]),
    );
  const earlier = [
    ["form", undefined, []],
    ["old", "dropped", []],
  ];
  expect(states(started("build", 2))).toEqual([
    earlier,
    [],
    [
      ["form", "blocked", ["api"]],
      ["old", "dropped", []],
      ["api", "ready", []],
    ],
  ]);
  expect(states(abandoned)).toEqual([earlier, [], []]);
});

test("a unit review opened in a review phase nests under that phase", () => {
  const steps = stepsOf(enter("build"), enter("review"));
  const rounds = [roundOf("r1", 3, { subject: unitSubject("u1"), phaseId: "review" })];
  const rows = changeRows(
    factsOf(started("review"), steps, { units: [unitOf("u1", "api")], rounds }),
  );
  expect(rows.map((r) => r.units.map((u) => u.steps.map((s) => s.key)))).toEqual([[], [["v~r1"]]]);
  expect(rows[1]?.children).toEqual([]);
});

test("a start that never finished is running only while it is the unit's work", () => {
  const receipts = [receipt("start", 1, 3), receipt("start", 2, 4, { digest: "d2" })];
  const unit = unitOf("u1", "api", { digest: "d2", receipts });
  const outcomes = (state: Parameters<typeof factsOf>[0], u = unit) =>
    changeRows(factsOf(state, build, { units: [u] })).flatMap((r) =>
      r.units.flatMap((l) => l.steps.map((s) => [s.name, s.outcome])),
    );
  expect(outcomes(started("build"))).toEqual([
    ["implement", "stopped"],
    ["retry", "running"],
  ]);
  expect(outcomes(abandoned)[1]).toEqual(["retry", "stopped"]);
  expect(outcomes(started("build"), { ...unit, digest: "d3" })[1]).toEqual(["retry", "stopped"]);
});

const looped = stepsOf(enter("build"), back("plan", 2, "split"), enter("build", 2));
const linesOf = (receipts: readonly ReturnType<typeof receipt>[], status: "running" | "done") =>
  changeRows(
    factsOf(started("build", 2), looped, { units: [unitOf("u1", "api", { status, receipts })] }),
  ).map((r) => r.units.map((u) => u.steps.map((s) => [s.key, s.name, s.outcome, s.at, s.final])));
const iso = (minute: number) => at(minute).toISOString();

test("a unit that finishes in a later build is in both build rows, the earlier one unchanged", () => {
  const start = receipt("start", 1, 1.5);
  const first = [["u~u1~1", "implement", "stopped", iso(1.5), true]];
  expect(linesOf([start], "running")).toEqual([[first], [], [[]]]);
  expect(linesOf([start, receipt("finish", 2, 4, green)], "done")).toEqual([
    [first],
    [],
    [[["u~u1~2", "implement", "green", iso(4), true]]],
  ]);
  expect(linesOf([start, receipt("finish", 2, 4)], "running")).toEqual([
    [first],
    [],
    [[["u~u1~2", "implement", "red", iso(4), true]]],
  ]);
});

test("receipts exactly at a phase change belong to the new row", () => {
  const start = receipt("start", 1, 3);
  expect(linesOf([start], "running")[2]).toEqual([
    [["u~u1~1", "implement", "running", iso(3), false]],
  ]);
  const finished = linesOf([receipt("start", 1, 1.5), receipt("finish", 2, 3, green)], "done");
  expect(finished[2]).toEqual([[["u~u1~2", "implement", "green", iso(3), true]]]);
});

test("a cancelled review of a unit is no result", () => {
  const subject = unitSubject("u1");
  const cancelled = { subject, state: "cancelled" } as const;
  const rounds = [
    roundOf("r1", 3, cancelled),
    roundOf("r2", 4, { ...cancelled, number: 2, findings: [findingOf("f1")] }),
  ];
  const units = [unitOf("u1", "client-ip")];
  const line = row(changeRows(factsOf(started("build"), build, { units, rounds })), "Build")
    ?.units[0];
  expect(line?.steps.map((s) => [s.name, s.outcome, s.final])).toEqual([
    ["review", "cancelled", true],
    ["re-review", "cancelled", false],
  ]);
});

describe("sessions of the fix loop", () => {
  const sessionsOf = (
    receipts: readonly ReturnType<typeof receipt>[],
    attempts: readonly ReturnType<typeof attemptOf>[],
    steps = build,
    sessions = attempts.map((a) => sessionOf(a.sessionId, { role: "implementer" })),
  ) =>
    changeRows(
      factsOf(started("build"), steps, {
        units: [unitOf("u1", "form", { receipts })],
        attempts,
        sessions,
      }),
    ).map((r) => r.units.flatMap((u) => u.steps.map((s) => [s.name, s.sessionId])));

  test("a step names the session on its finish when its start has none", () => {
    const finish = receipt("finish", 2, 5, { sessionId: idOf("session", "impl") });
    expect(sessionsOf([receipt("start", 1, 3), finish], [])[1]).toEqual([["implement", "impl"]]);
  });

  test("a step without a finish names the latest session opened for it", () => {
    const receipts = [receipt("start", 1, 3), receipt("finish", 2, 6), receipt("start", 3, 7)];
    const attempts = [attemptOf("s1", 4), attemptOf("s2", 5), attemptOf("s3", 8)];
    expect(sessionsOf(receipts, attempts)[1]).toEqual([
      ["implement", "s2"],
      ["retry", "s3"],
    ]);
    expect(sessionsOf([receipt("start", 1, 3)], [])[1]).toEqual([["implement", undefined]]);
  });

  test("a session that was reserved but never opened is not named", () => {
    const attempts = [attemptOf("reserved", 4)];
    const other = [sessionOf("m")];
    expect(sessionsOf([receipt("start", 1, 3)], attempts, build, other)[1]).toEqual([
      ["implement", undefined],
    ]);
  });

  test("a step names the successor a restart opened for the task", () => {
    const task = { role: "implementer", taskId: "task-of-dead" } as const;
    const sessions = [
      sessionOf("dead", { ...task, state: "failed" }),
      sessionOf("successor", { ...task, createdAt: at(5) }),
      sessionOf("m", { createdAt: at(6) }),
    ];
    const start = receipt("start", 1, 3);
    const attempts = [attemptOf("dead", 4)];
    expect(sessionsOf([start], attempts, build, sessions)[1]).toEqual([["implement", "successor"]]);
    const finish = receipt("finish", 2, 7, { sessionId: idOf("session", "dead") });
    expect(sessionsOf([start, finish], attempts, build, sessions)[1]).toEqual([
      ["implement", "dead"],
    ]);
  });

  test("a review names the successor a restart opened for its reviewer", () => {
    const task = { role: "reviewer", taskId: "task-of-dead" } as const;
    const sessions = [
      sessionOf("dead", { ...task, state: "failed" }),
      sessionOf("successor", { ...task, createdAt: at(5) }),
      sessionOf("m", { createdAt: at(6) }),
    ];
    const reviewerSession = idOf("session", "dead");
    const units = [unitOf("u1", "form", { receipts: [receipt("start", 1, 3)] })];
    const rounds = [
      roundOf("r1", 4, { subject: unitSubject("u1"), reviewerSession }),
      roundOf("r2", 5, { reviewerSession }),
    ];
    const built = row(
      changeRows(factsOf(started("build"), build, { units, rounds, sessions })),
      "Build",
    );
    expect(built?.units[0]?.steps.at(-1)).toMatchObject({ name: "review", sessionId: "successor" });
    expect(built?.children).toMatchObject([{ kind: "review", sessionId: "successor" }]);
  });

  test("a session opened in a later phase iteration is not of the earlier step", () => {
    const steps = stepsOf(enter("build"), back("plan", 2, "split"), enter("build", 2));
    const attempts = [attemptOf("s1", 1.6), attemptOf("s2", 4)];
    expect(sessionsOf([receipt("start", 1, 1.5)], attempts, steps)[0]).toEqual([
      ["implement", "s1"],
    ]);
  });
});
