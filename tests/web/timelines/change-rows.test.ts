import { describe, expect, test } from "bun:test";
import { STEP_KINDS } from "@livespec/changes";
import { idOf, REQUEST_KINDS, type RequestKind } from "@livespec/contracts";
import { formatReference } from "@livespec/references";
import {
  changeRows,
  expectedPhases,
  type TimelineRow,
} from "../../../apps/web/src/lib/features/timelines/domain.ts";
import {
  abandoned,
  at,
  back,
  changeOf,
  enter,
  factsOf,
  findingOf,
  fixed,
  inPhase,
  merged,
  requestOf,
  roundOf,
  started,
  stepsOf,
} from "./support.ts";

const phases = (rows: readonly TimelineRow[]) => rows.filter((r) => r.kind === "phase");
const titles = (rows: readonly TimelineRow[]) => rows.map((r) => r.title);
const flow = { id: "v1", number: 1, phaseIds: ["define", "plan", "build", "review", "ship"] };

const REASON = "U3 needs a requirement change";
const loop = stepsOf(
  ["created", { actor: "user" }],
  ["started", { actor: "user" }],
  enter("define"),
  enter("plan"),
  enter("build"),
  back("define", 2, REASON),
  enter("plan", 2),
);

test("Loop shows as new rows", () => {
  const rows = phases(changeRows(factsOf(started("plan", 2), loop)));
  expect(titles(rows)).toEqual(["Define", "Plan", "Build", "Define (2)", "Plan (2)"]);
  expect(rows.map((r) => r.outcome)).toEqual(["done", "done", "returned", "done", "current"]);
  expect(rows.map((r) => r.note)).toEqual([undefined, undefined, undefined, REASON, undefined]);
  expect(rows.map((r) => r.iteration)).toEqual([1, 1, 1, 2, 2]);
});

test("rows follow seq, with stable keys, actor and ISO time", () => {
  const rows = changeRows(factsOf(started("plan", 2), loop.toReversed()));
  expect(rows.map((r) => r.key)).toEqual(["s1", "s2", "s3", "s4", "s5", "s6", "s7"]);
  expect(rows[0]).toMatchObject({ kind: "event", actor: "you", at: at(1).toISOString() });
});

test("Abandoned change", () => {
  const steps = stepsOf(["created"], enter("define"), enter("plan"), ["abandoned"]);
  const rows = changeRows(factsOf(abandoned, steps));
  expect(rows.find((r) => r.title === "Plan")?.outcome).toBe("stopped");
  expect(rows.at(-1)?.title).toBe("Abandoned");
});

test("a merged change closes its last phase as done and all its rows are final", () => {
  const steps = stepsOf(["created"], enter("define"), enter("ship"), [
    "merged",
    { actor: "application" },
  ]);
  const rows = changeRows(factsOf(merged, steps));
  expect(rows.map((r) => r.outcome)).toEqual([undefined, "done", "done", undefined]);
  expect(rows.at(-1)).toMatchObject({ title: "Merged", actor: "livespec" });
  expect(rows.every((r) => r.final)).toBe(true);
});

test("a phase row stays open while its detail can still change", () => {
  const rows = phases(changeRows(factsOf(started("plan", 2), loop)));
  // Define and Plan were replaced; Build has no document; Define (2) shows the live delta.
  expect(rows.map((r) => r.final)).toEqual([true, true, true, false, false]);
});

describe("expected phases", () => {
  test("phases after the current one", () => {
    expect(expectedPhases(flow, changeOf(started("build")))).toEqual([
      { phaseId: "review", label: "Review" },
      { phaseId: "ship", label: "Ship" },
    ]);
  });
  test("No expected steps outside a running flow", () => {
    expect(expectedPhases(flow, changeOf({ stage: "not-started" }))).toEqual([]);
    expect(expectedPhases(flow, changeOf(merged))).toEqual([]);
    expect(expectedPhases(undefined, changeOf(started("build")))).toEqual([]);
    expect(expectedPhases(flow, changeOf(started("legacy")))).toEqual([]);
  });
});

const toBuild = stepsOf(["created"], enter("define"), enter("build"));

test("Progress of the main agent", () => {
  const steps = stepsOf(
    ["created"],
    enter("define"),
    ["document-written", { detail: "problem,scope" }],
    ["progress", { reason: "spec drafted", detail: "progress" }],
    ["progress", { reason: "waiting for the approval", detail: "ready" }],
    ["progress", { reason: "the pack is missing", detail: "blocked" }],
  );
  const rows = changeRows(factsOf(started("define"), steps)).slice(2);
  expect(rows.map((r) => [r.title, r.note])).toEqual([
    ["Change document written", undefined],
    ["Progress", "spec drafted"],
    ["Ready", "waiting for the approval"],
    ["Blocked", "the pack is missing"],
  ]);
});

test("Own answer is shown", () => {
  const answer = {
    optionId: "own",
    ownAnswer: "use the socket address",
    notes: "",
    at: at(9),
  };
  const asked = requestOf("q1", 4, { origin: inPhase("build"), state: "answered", answer });
  const rows = changeRows(factsOf(started("build"), toBuild, { requests: [asked] }));
  expect(rows.find((r) => r.title === "Build")?.children).toMatchObject([
    {
      key: "q~q1",
      kind: "request",
      title: "Question",
      note: "use the socket address",
      actor: "you",
      at: at(9).toISOString(),
      outcome: "done",
      waiting: false,
      final: true,
    },
  ]);
});

test("a gate answer shows the option's label on its phase", () => {
  const answer = { optionId: "approve", label: "Approve", notes: "", at: at(9) };
  const gate = requestOf("g1", 2, {
    kind: "define-gate",
    origin: inPhase("define"),
    state: "answered",
    answer,
  });
  const rows = changeRows(factsOf(started("build"), toBuild, { requests: [gate] }));
  expect(rows.find((r) => r.title === "Define")?.children).toMatchObject([
    { title: "Define gate", note: "Approve", actor: "you" },
  ]);
});

test("Open question marks its row", () => {
  const asked = requestOf("q1", 4, { origin: inPhase("build") });
  const rows = changeRows(factsOf(started("build"), toBuild, { requests: [asked] }));
  expect(rows.map((r) => r.waiting)).toEqual([false, false, true]);
  expect(rows[2]?.children).toMatchObject([
    {
      waiting: true,
      note: "Which address?",
      final: false,
      reference: formatReference({ kind: "request", id: "q1", version: 1 }),
    },
  ]);
});

test("a request that awaits its revision or was withdrawn does not wait for you", () => {
  const requests = [
    requestOf("q1", 4, { origin: inPhase("build"), awaitingRevision: true }),
    requestOf("q2", 5, { origin: inPhase("build"), state: "withdrawn" }),
  ];
  const row = changeRows(factsOf(started("build"), toBuild, { requests }))[2];
  expect(row?.waiting).toBe(false);
  expect(row?.children.map((c) => [c.note, c.outcome])).toEqual([
    ["Changes requested", "current"],
    ["Withdrawn", "stopped"],
  ]);
});

test("change reviews nest with the requests of their phase, oldest first", () => {
  const facts = factsOf(started("build"), toBuild, {
    requests: [requestOf("q1", 5, { origin: inPhase("build") })],
    rounds: [
      roundOf("r1", 4, { persona: "security", findings: [findingOf("f1")] }),
      roundOf("r2", 6, { persona: "security", number: 2 }),
      roundOf("r3", 7, { state: "open" }),
      roundOf("r4", 8, { findings: [findingOf("f2", { disposition: fixed })] }),
      roundOf("r5", 9, { number: 2, state: "cancelled", summary: "interrupted" }),
      roundOf("r6", 10, { number: 3, state: "cancelled", findings: [findingOf("f3")] }),
    ],
  });
  const children = changeRows(facts)[2]?.children ?? [];
  expect(children.map((c) => [c.key, c.title, c.note, c.outcome, c.final])).toEqual([
    ["v~r1", "Review · security", "1 finding", "done", false],
    ["q~q1", "Question", "Which address?", "current", false],
    ["v~r2", "Review · security (2)", "Clean", "done", true],
    ["v~r3", "Review", undefined, "current", false],
    ["v~r4", "Review", "1 finding", "done", true],
    ["v~r5", "Review (2)", "Cancelled", "stopped", true],
    ["v~r6", "Review (3)", "Cancelled", "stopped", false],
  ]);
  expect(children[0]?.sessionId).toBe("s-r1");
});

describe("odd histories keep every step", () => {
  test("abandoned before Start", () => {
    const rows = changeRows(factsOf(abandoned, stepsOf(["created"], ["abandoned"])));
    expect(titles(rows)).toEqual(["Created", "Abandoned"]);
  });
  test("a phase id that is not in the flow", () => {
    const rows = changeRows(factsOf(started("legacy_check"), stepsOf(enter("legacy_check"))));
    expect(titles(rows)).toEqual(["Legacy Check"]);
  });
  test("a request without an origin goes under the current phase, else under the last row", () => {
    const requests = [requestOf("q1", 9)];
    const running = changeRows(
      factsOf(
        started("build"),
        [...toBuild, ...stepsOf(["paused"]).map((s) => ({ ...s, seq: 9 }))],
        {
          requests,
        },
      ),
    );
    expect(running.map((r) => r.children.length)).toEqual([0, 0, 1, 0]);
    const notStarted = changeRows(
      factsOf({ stage: "not-started" }, stepsOf(["created"], ["priority-changed"]), { requests }),
    );
    expect(notStarted.map((r) => r.children.length)).toEqual([0, 1]);
  });
  test("a request or review of an iteration without a row goes under the last row", () => {
    const facts = factsOf(started("build"), toBuild, {
      requests: [requestOf("q1", 4, { origin: inPhase("plan", 7) })],
      rounds: [roundOf("r1", 5, { phaseId: "gone" })],
    });
    expect(
      changeRows(facts)
        .at(-1)
        ?.children.map((c) => c.key),
    ).toEqual(["q~q1", "v~r1"]);
  });
  test("a request without any recorded step is still a row", () => {
    const facts = factsOf({ stage: "not-started" }, [], { requests: [requestOf("q1", 4)] });
    expect(changeRows(facts).map((r) => r.key)).toEqual(["q~q1"]);
  });
});

test("every step kind has a title", () => {
  const events = STEP_KINDS.filter((k) => !k.startsWith("phase-"));
  const steps = stepsOf(...events.map((k) => [k] as const));
  expect(titles(changeRows(factsOf(started("build"), steps)))).toEqual([
    "Created",
    "Context amended",
    "Started",
    "Session opened",
    "New session",
    "Waiting for a dependency",
    "Paused",
    "Resumed",
    "Interrupted",
    "Priority changed",
    "Dependencies changed",
    "Stuck",
    "Change document written",
    "Progress",
    "Abandoned",
    "Merged",
  ]);
});

test("notes name the new priority, the iterations and the merge commit", () => {
  const steps = stepsOf(
    ["priority-changed", { detail: "high" }],
    ["stuck-raised", { detail: "3" }],
    ["dependency-wait", { detail: "chg-internal-id" }],
    ["merged", { detail: "0123456789abcdef" }],
  );
  expect(changeRows(factsOf(merged, steps)).map((r) => r.note)).toEqual([
    "high",
    "3 iterations",
    undefined,
    "0123456",
  ]);
});

test("a request shows who raised it", () => {
  const sessionId = idOf("session", "m");
  const actorOf = (kind: RequestKind, origin = inPhase("build")) =>
    changeRows(
      factsOf(started("build"), toBuild, { requests: [requestOf("q1", 4, { kind, origin })] }),
    )
      .flatMap((r) => r.children)
      .map((c) => c.actor);
  const raised = Object.fromEntries(REQUEST_KINDS.map((kind) => [kind, actorOf(kind)[0]]));
  expect(raised).toEqual({
    "shaping-review": "livespec",
    "define-gate": "agent",
    "plan-gate": "agent",
    question: "agent",
    stuck: "livespec",
    amendment: "livespec",
    "new-dependency": "agent",
    "scope-decision": "agent",
    "ship-gate": "agent",
  });
  expect(actorOf("amendment", { ...inPhase("build"), sessionId })).toEqual(["agent"]);
});
