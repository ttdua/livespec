import { describe, expect, test } from "bun:test";
import { idOf, OUTPUT_TAIL_BYTES } from "@livespec/contracts";
import type { RequestRow } from "@livespec/requests";
import { phaseEntryKey } from "@livespec/changes";
import type { DeltaOp, DocItem } from "@livespec/durable-docs";
import type { Input } from "@livespec/inputs";
import { formatReference } from "@livespec/references";
import {
  changeRows,
  parseRowKey,
  rowDetail,
  shapingRowDetail,
  type DetailBlock,
  type RowExtras,
} from "../../../apps/web/src/lib/features/timelines/domain.ts";
import {
  at,
  back,
  changeId,
  enter,
  factsOf,
  findingOf,
  fixed,
  receipt,
  requestOf,
  roundOf,
  run,
  shapingOf,
  shapingSteps,
  started,
  stepsOf,
  unitOf,
  unitSubject,
} from "./support.ts";

const none = { brief: [], report: [], documents: [] };
const noExtras: RowExtras = { inputs: [], delta: [], living: [], names: new Map() };
const build = stepsOf(["created"], enter("build"));

const contract = { verify: "bun test client-ip", files: ["src/net/client-ip.ts"] };
const contractBrief: DetailBlock[] = [
  { kind: "text", text: "Verify: bun test client-ip" },
  { kind: "list", items: ["src/net/client-ip.ts"] },
];
const unitDetail = (over: Parameters<typeof receipt>[3], digest = "d1") => {
  const receipts = [receipt("start", 1, 3), receipt("finish", 2, 4, over)];
  const unit = unitOf("u1", "client-ip", { contract, receipts, digest });
  return rowDetail("u~u1~1", factsOf(started("build"), build, { units: [unit] }), noExtras);
};

describe("unit steps", () => {
  test("Red unit step shows its output", () => {
    expect(unitDetail({ run: run("red", "1 fail") })).toEqual({
      brief: contractBrief,
      report: [
        { kind: "text", text: "Verify of the unit failed with exit code 1" },
        { kind: "output", text: "1 fail", cut: false },
      ],
      documents: [],
    });
  });

  test("Merge conflict is the reason", () => {
    expect(unitDetail({ run: run("green"), merge: { conflict: ["x.ts"] } })?.report).toEqual([
      { kind: "text", text: "Merge conflict" },
      { kind: "list", items: ["x.ts"] },
    ]);
  });

  test("a red change run is the reason", () => {
    const changeRun = run("red", "broke main");
    const merge = { sha: "0123456789" };
    expect(unitDetail({ run: run("green", "ok"), merge, changeRun })?.report).toEqual([
      { kind: "text", text: "Verify on the change branch failed with exit code 1" },
      { kind: "output", text: "broke main", cut: false },
    ]);
  });

  test("a change run that could not run shows its reason", () => {
    const changeRun = { outcome: "cannot-run", reason: "timed out", outputTail: "" } as const;
    expect(
      unitDetail({ run: run("green"), merge: { sha: "0123456789" }, changeRun })?.report,
    ).toEqual([{ kind: "text", text: "Verify on the change branch could not run: timed out" }]);
  });

  test("a green step names its merge", () => {
    const over = {
      outcome: "green",
      run: run("green"),
      merge: { sha: "0123456789" },
      changeRun: run("green"),
    } as const;
    expect(unitDetail(over)?.report).toEqual([
      { kind: "text", text: "Verify passed, merged as 0123456" },
    ]);
  });

  test("output at the stored limit is marked as cut", () => {
    const report = unitDetail({ run: run("red", "x".repeat(OUTPUT_TAIL_BYTES)) })?.report;
    expect(report?.[1]).toMatchObject({ kind: "output", cut: true });
  });

  test("a step of an amended contract does not show the current one", () => {
    expect(unitDetail({}, "d2")?.brief).toEqual([{ kind: "replaced" }]);
  });

  test("work that finished in a later build reports on the row of that build", () => {
    const steps = stepsOf(enter("build"), back("plan", 2, "split"), enter("build", 2));
    const receipts = [receipt("start", 1, 1.5), receipt("finish", 2, 4, { run: run("red", "x") })];
    const units = [unitOf("u1", "client-ip", { contract, receipts })];
    const facts = factsOf(started("build", 2), steps, { units });
    expect(rowDetail("u~u1~1", facts, noExtras)).toEqual({
      brief: contractBrief,
      report: [],
      documents: [],
    });
    const later = rowDetail("u~u1~2", facts, noExtras);
    expect(later?.brief).toEqual(contractBrief);
    expect(later?.report).toHaveLength(2);
  });

  test("a unit review of an amended contract does not show the current one", () => {
    const briefAt = (minute: number) => {
      const receipts = [
        receipt("start", 1, 3),
        receipt("finish", 2, 4),
        receipt("start", 3, 6, { digest: "d2" }),
      ];
      const units = [unitOf("u1", "client-ip", { contract, receipts, digest: "d2" })];
      const rounds = [roundOf("r1", minute, { subject: unitSubject("u1") })];
      return rowDetail("v~r1", factsOf(started("build"), build, { units, rounds }), noExtras)
        ?.brief;
    };
    const commit = { kind: "text", text: "Reviewed commit feedbeef" } as const;
    expect(briefAt(5)).toEqual([{ kind: "replaced" }, commit]);
    expect(briefAt(6)).toEqual([...contractBrief, commit]);
    expect(briefAt(2)).toEqual([...contractBrief, commit]);
  });

  test("a unit review shows the contract, the commit and its findings", () => {
    const rounds = [
      roundOf("r1", 5, {
        subject: unitSubject("u1"),
        summary: "One gap",
        findings: [findingOf("f1")],
      }),
    ];
    const units = [unitOf("u1", "client-ip", { contract })];
    const facts = factsOf(started("build"), build, { units, rounds });
    expect(rowDetail("v~r1", facts, noExtras)).toEqual({
      brief: [...contractBrief, { kind: "text", text: "Reviewed commit feedbeef" }],
      report: [
        { kind: "text", text: "One gap" },
        { kind: "list", items: ["major · Cap is off by one · open"] },
      ],
      documents: [],
    });
  });
});

test("Review row shows its findings", () => {
  const rounds = [roundOf("r1", 4, { findings: [findingOf("f1", { disposition: fixed })] })];
  const detail = rowDetail("v~r1", factsOf(started("build"), build, { rounds }), noExtras);
  expect(detail).toEqual({
    brief: [{ kind: "text", text: "Reviewed commit feedbeef" }],
    report: [{ kind: "list", items: ["major · Cap is off by one · fixed"] }],
    documents: [],
  });
});

test("a request shows its ask and its answer with notes", () => {
  const answer = { optionId: "a", label: "Socket", notes: "Never the header", at: at(5) };
  const requests = [requestOf("q1", 4, { state: "answered", answer }), requestOf("q2", 5)];
  const facts = factsOf(started("build"), build, { requests });
  expect(rowDetail("q~q1", facts, noExtras)).toEqual({
    brief: [
      { kind: "text", text: "Which address?" },
      { kind: "text", text: "The cap needs it" },
    ],
    report: [
      { kind: "text", text: "Socket" },
      { kind: "text", text: "Never the header" },
    ],
    documents: [],
  });
  expect(rowDetail("q~q2", facts, noExtras)?.report).toEqual([]);
});

const projectId = idOf("project", "p1");
const opBase = { changeId, projectId, requirementBases: null };
const delta: readonly DeltaOp[] = [
  {
    ...opBase,
    itemId: idOf("doc", "d1"),
    kind: "requirement",
    op: "add",
    baseVersion: null,
    content: {
      capabilityId: idOf("doc", "c1"),
      name: "Cap per IP",
      text: "",
      position: 1,
      scenarios: [],
    },
    seq: 1,
  },
  {
    ...opBase,
    itemId: idOf("doc", "d2"),
    kind: "glossary-term",
    op: "remove",
    baseVersion: 4,
    content: null,
    seq: 2,
  },
];
const living: readonly DocItem[] = [
  {
    id: idOf("doc", "d2"),
    kind: "glossary-term",
    version: 4,
    content: { term: "Burst", definition: "" },
  },
];

describe("phase rows", () => {
  const steps = stepsOf(enter("define"), enter("plan"), back("define", 2, "gap"));
  const facts = factsOf(started("define", 2), steps, {
    units: [unitOf("u1", "api"), unitOf("u2", "old", { dropped: true })],
  });
  const extras = { ...noExtras, delta, living };

  test("Earlier define row", () => {
    expect(rowDetail("s1", facts, extras)?.documents).toEqual([{ kind: "replaced" }]);
    expect(rowDetail("s3", facts, extras)?.documents).toEqual([
      {
        kind: "references",
        items: [
          { label: "Cap per IP (add)", itemKind: "requirement" },
          {
            label: "Burst (remove)",
            itemKind: "glossary term",
            ref: formatReference({ kind: "document", id: "term:d2", version: 4 }),
          },
        ],
      },
    ]);
  });

  test("the latest plan row lists the units of the plan", () => {
    expect(rowDetail("s2", facts, extras)?.documents).toEqual([
      {
        kind: "references",
        items: [{ label: "api", ref: formatReference({ kind: "unit", id: "u1", version: 1 }) }],
      },
    ]);
  });

  test("the brief is the phase entry, found among every main session's Inputs", () => {
    const input = (id: string, session: string, key: string, text: string): Input => ({
      id: idOf("input", id),
      projectId,
      sessionId: idOf("session", session),
      class: "instruction",
      text,
      idempotencyKey: key,
      state: "read",
      position: 1,
      enqueuedAt: at(1),
    });
    const key = (phaseId: string, iteration: number) =>
      phaseEntryKey(changeId, { phaseId, iteration });
    const inputs = [
      input("i1", "s1", `change:${changeId}:context`, "context"),
      input("i2", "s1", key("define", 1), "first"),
      input("i3", "s2", key("define", 2), "second"),
    ];
    const briefOf = (row: string, entryKey: string) =>
      rowDetail(row, facts, { ...extras, inputs, entryKey })?.brief;
    expect(briefOf("s1", key("define", 1))).toEqual([{ kind: "text", text: "first" }]);
    expect(briefOf("s3", key("define", 2))).toEqual([{ kind: "text", text: "second" }]);
    expect(briefOf("s2", key("plan", 1))).toEqual([]);
  });
});

describe("event rows", () => {
  test("Row without data", () => {
    const facts = factsOf(started("build", 1, true), stepsOf(["paused"]));
    expect(rowDetail("s1", facts, noExtras)).toEqual(none);
  });

  test("the context of the change, each note on the row that added it", () => {
    const steps = stepsOf(["created"], ["context-amended"], ["context-amended"]);
    const context = { summary: "Cap requests", references: [], notes: ["given", "one", "two"] };
    const facts = factsOf({ stage: "not-started" }, steps, { change: { context } });
    expect(["s1", "s2", "s3"].map((k) => rowDetail(k, facts, noExtras)?.brief)).toEqual([
      [
        { kind: "text", text: "Cap requests" },
        { kind: "list", items: ["given"] },
      ],
      [{ kind: "text", text: "one" }],
      [{ kind: "text", text: "two" }],
    ]);
  });

  test("a dependency wait names the changes", () => {
    const steps = stepsOf(["dependency-wait", { detail: "c1,c2" }]);
    const names = new Map([[idOf("change", "c1"), "login"]]);
    const facts = factsOf(started("build"), steps);
    expect(rowDetail("s1", facts, { ...noExtras, names })?.report).toEqual([
      {
        kind: "references",
        items: [
          { label: "login", ref: formatReference({ kind: "change", id: "c1", version: 1 }) },
          { label: "Change", ref: formatReference({ kind: "change", id: "c2", version: 1 }) },
        ],
      },
    ]);
  });
});

test("an unknown key has no detail", () => {
  const facts = factsOf(started("build"), build, { units: [unitOf("u1", "api")] });
  for (const key of ["s99", "u~u1~1", "u~nope~1", "v~r1", "q~q1", "", "s", "s1x", "x~1", "s0"]) {
    expect(rowDetail(key, facts, noExtras)).toBeUndefined();
  }
});

test("every key of a timeline has a detail", () => {
  const facts = factsOf(started("build"), build, {
    units: [unitOf("a~b", "api", { receipts: [receipt("start", 1, 3)] })],
    rounds: [roundOf("r1", 4), roundOf("r2", 5, { subject: unitSubject("a~b") })],
    requests: [requestOf("q1", 4)],
  });
  const keys = changeRows(facts).flatMap((r) => [
    r.key,
    ...r.children.map((c) => c.key),
    ...r.units.flatMap((u) => u.steps.map((s) => s.key)),
  ]);
  expect(keys).toEqual(["s1", "s2", "v~r1", "q~q1", "u~a~b~1", "v~r2"]);
  for (const key of keys) expect(rowDetail(key, facts, noExtras)).toBeDefined();
});

test("parseRowKey reads each kind of key", () => {
  expect(parseRowKey("s12")).toEqual({ kind: "step", seq: 12 });
  expect(parseRowKey("u~a~b~3")).toEqual({ kind: "unit", unitId: "a~b", seq: 3 });
  expect(parseRowKey("v~r~1")).toEqual({ kind: "review", reviewId: "r~1" });
  expect(parseRowKey("q~q1")).toEqual({ kind: "request", requestId: "q1" });
  expect(["u~a", "u~~1", "v~", "q~", "u~a~0"].map(parseRowKey)).toEqual(
    Array.from({ length: 5 }, () => undefined),
  );
});

describe("Shaping rows", () => {
  const brief = {
    decisions: ["Cap per IP"],
    changes: [
      {
        base: "per-ip-cap",
        intent: "Cap requests",
        scope: "",
        outOfScope: "",
        affected: [],
        constraints: [],
        openQuestions: [],
        priority: "normal" as const,
        dependsOn: [],
        tags: [],
        covers: [],
      },
    ],
    amendments: [],
  };
  const steps = shapingSteps(
    ["findings-recorded", { detail: "1" }],
    ["brief-submitted"],
    ["changes-requested", { detail: "split the cap" }],
    ["brief-submitted", { round: 2 }],
  );
  const finding = {
    seq: 1,
    claim: "No cap exists",
    status: "confirmed" as const,
    evidence: [{ kind: "file" as const, path: "src/limits/check.ts", line: 12 }],
    round: 1,
    recordedAt: at(1),
  };
  const later = { ...finding, seq: 2, recordedAt: at(3) };
  const facts = {
    detail: shapingOf({ brief, findings: [finding, later] }),
    steps,
    requests: [requestOf("q1", 1)],
  };

  test("only the latest brief is shown", () => {
    expect(shapingRowDetail("s2", facts)?.documents).toEqual([{ kind: "replaced" }]);
    expect(shapingRowDetail("s4", facts)?.documents).toEqual([
      { kind: "list", items: ["Cap per IP"] },
      { kind: "list", items: ["per-ip-cap: Cap requests"] },
    ]);
  });

  test("findings show on the row that recorded them, a note as report", () => {
    expect(shapingRowDetail("s1", facts)?.report).toEqual([
      { kind: "list", items: ["No cap exists · confirmed · src/limits/check.ts:12"] },
    ]);
    expect(shapingRowDetail("s3", facts)?.report).toEqual([
      { kind: "text", text: "split the cap" },
    ]);
    expect(shapingRowDetail("q~q1", facts)?.brief).toHaveLength(2);
    expect(shapingRowDetail("v~r1", facts)).toBeUndefined();
    expect(shapingRowDetail("s9", facts)).toBeUndefined();
  });

  test("a review reports the notes of the changes request that closed it", () => {
    const review = (id: string, state: RequestRow["state"]) =>
      requestOf(id, 1, { kind: "shaping-review", state });
    const rounds = {
      detail: shapingOf({ round: 3 }),
      steps: shapingSteps(
        ["brief-submitted", { detail: "rq1" }],
        ["changes-requested", { detail: "split the cap" }],
        ["brief-submitted", { round: 2, detail: "rq2" }],
        ["changes-requested", { round: 2, detail: "name the default" }],
        ["brief-submitted", { round: 3, detail: "rq3" }],
      ),
      requests: [
        review("rq1", "changes-requested"),
        review("rq2", "changes-requested"),
        review("rq3", "open"),
      ],
    };
    const reportOf = (id: string) => shapingRowDetail(`q~${id}`, rounds)?.report;
    expect(reportOf("rq1")).toEqual([{ kind: "text", text: "split the cap" }]);
    expect(reportOf("rq2")).toEqual([{ kind: "text", text: "name the default" }]);
    expect(reportOf("rq3")).toEqual([]);
  });

  test("steps with the same time keep their own findings, by count and seq", () => {
    const at1 = at(1);
    const recorded = {
      detail: shapingOf({
        findings: [3, 1, 2].map((seq) => ({ ...finding, seq, claim: `claim ${seq}` })),
      }),
      steps: shapingSteps(
        ["findings-recorded", { detail: "2", at: at1 }],
        ["progress", { detail: "7" }],
        ["findings-recorded", { detail: "1", at: at1 }],
      ),
      requests: [],
    };
    const claims = (key: string) => {
      const [block] = shapingRowDetail(key, recorded)?.report ?? [];
      return block?.kind === "list" ? block.items.map((i) => i.split(" · ")[0]) : [];
    };
    expect(claims("s1")).toEqual(["claim 1", "claim 2"]);
    expect(claims("s3")).toEqual(["claim 3"]);
  });

  test("an approval lists the changes", () => {
    const outcome = {
      created: [{ id: changeId, name: "per-ip-cap", index: 0 }],
      amended: [{ id: idOf("change", "c2"), name: "login" }],
    };
    const state = { stage: "approved", activatedAt: at(0), closedAt: at(9), outcome } as const;
    const approved = {
      ...facts,
      detail: shapingOf({ state }),
      steps: shapingSteps(["approved"]),
    };
    expect(shapingRowDetail("s1", approved)?.documents).toMatchObject([
      { kind: "references", items: [{ label: "per-ip-cap" }, { label: "login" }] },
    ]);
  });
});

test("a cancelled review gives the reason as its report", () => {
  const rounds = [roundOf("r1", 4, { state: "cancelled", summary: "the change was interrupted" })];
  const detail = rowDetail("v~r1", factsOf(started("build"), build, { rounds }), noExtras);
  expect(detail?.report).toEqual([{ kind: "text", text: "the change was interrupted" }]);
});
