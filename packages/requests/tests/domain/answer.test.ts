import { domainError } from "@livespec/contracts";
import { describe, expect, test } from "bun:test";
import { decideAnswer } from "../../src/domain/answer.ts";
import { content, facts, openRequest, rid } from "./testkit.ts";
import type { FindingsReport, Request } from "../../src/domain/request.ts";

const CV = "1|document/d1@1";
const openFinding: FindingsReport = {
  ran: true,
  findings: [{ id: "f1", title: "t", severity: "minor", open: true }],
};
const closed = openRequest({
  state: { stage: "withdrawn", reason: "x", at: new Date(0) },
});
const awaiting = openRequest({ state: { stage: "open", awaitingRevision: true } });

type Row = [string, Request, Parameters<typeof decideAnswer>[1], string | undefined, string];
const rows: Row[] = [
  ["no option + closed", closed, { contentVersion: "x" }, "x", "invalid-answer"],
  ["closed + awaiting", closed, { optionId: "zz", contentVersion: "x" }, "x", "request-closed"],
  [
    "awaiting + unknown",
    awaiting,
    { optionId: "zz", contentVersion: "x" },
    "x",
    "awaiting-revision",
  ],
  [
    "unknown + stale",
    openRequest(),
    { optionId: "zz", contentVersion: "old" },
    CV,
    "unknown-option",
  ],
  ["stale + findings", openRequest(), { optionId: "a", contentVersion: "old" }, CV, "stale"],
];

describe("decideAnswer refusal order", () => {
  test.each(rows)("%s", (_n, r, input, cv, code) => {
    const d = decideAnswer(
      r,
      input,
      { contentVersion: cv ?? CV, findings: openFinding, conditions: undefined },
      facts(),
    );
    expect(d.ok ? "ok" : d.error.code).toBe(code);
  });
});

describe("decideAnswer", () => {
  test("success answers, records the user and plans effects", () => {
    const d = decideAnswer(
      openRequest(),
      { optionId: "b", notes: "go", contentVersion: CV },
      { contentVersion: CV, findings: undefined, conditions: undefined },
      facts(),
    );
    if (!d.ok) throw new Error("expected ok");
    const o = d.value;
    expect(o.request.state).toMatchObject({
      stage: "answered",
      answer: { optionId: "b", notes: "go", actor: "user" },
    });
    expect(o.request.version).toBe(2);
    expect(o.rounds[0]?.outcome).toBe("answered");
    expect(o.events.map((e) => e.type)).toEqual(["request.answered"]);
    expect(o.inputs).toHaveLength(1);
    expect(o.inputs[0]).toMatchObject({ class: "answer", key: `request:${rid}:answer` });
    expect(o.inputs[0]?.text).toContain("Port");
    expect(o.inputs[0]?.text).toContain("go");
    expect(o.clearDraft).toBe(true);
  });

  test("the recommended option is not applied without optionId", () => {
    const d = decideAnswer(
      openRequest(),
      { contentVersion: CV },
      { contentVersion: CV, findings: undefined, conditions: undefined },
      facts(),
    );
    expect(d.ok ? "ok" : d.error.code).toBe("invalid-answer");
  });

  test("own answer on a question with text", () => {
    const r = openRequest({ content: { ...content, allowOwnAnswer: true } });
    const ok = decideAnswer(
      r,
      { optionId: "own", ownAnswer: "Use the socket address", contentVersion: CV },
      { contentVersion: CV, findings: undefined, conditions: undefined },
      facts(),
    );
    expect(ok.ok && ok.value.request.state).toMatchObject({
      answer: { optionId: "own", ownAnswer: "Use the socket address" },
    });
    const empty = decideAnswer(
      r,
      { optionId: "own", ownAnswer: " ", contentVersion: CV },
      { contentVersion: CV, findings: undefined, conditions: undefined },
      facts(),
    );
    expect(empty.ok ? "ok" : empty.error.code).toBe("invalid-answer");
  });

  test("own on a stuck request is an unknown option", () => {
    const d = decideAnswer(
      openRequest({ kind: "stuck" }),
      { optionId: "own", ownAnswer: "x", contentVersion: CV },
      { contentVersion: CV, findings: undefined, conditions: undefined },
      facts(),
    );
    expect(d.ok ? "ok" : d.error.code).toBe("unknown-option");
  });

  test("a gate approval without a findings report is a caller bug", () => {
    const gate = openRequest({ kind: "define-gate" });
    const input = { optionId: "a", contentVersion: CV };
    expect(() =>
      decideAnswer(
        gate,
        input,
        { contentVersion: CV, findings: undefined, conditions: undefined },
        facts(),
      ),
    ).toThrow();
    expect(() =>
      decideAnswer(
        { ...gate, kind: "plan-gate" },
        input,
        { contentVersion: CV, findings: undefined, conditions: undefined },
        facts(),
      ),
    ).toThrow();
  });

  test("a review that did not run approves; other kinds accept undefined", () => {
    const input = { optionId: "a", contentVersion: CV };
    const ran = { ran: false, findings: [] };
    const gate = openRequest({ kind: "define-gate" });
    expect(
      decideAnswer(
        gate,
        input,
        { contentVersion: CV, findings: ran, conditions: undefined },
        facts(),
      ).ok,
    ).toBe(true);
    const ship = openRequest({ kind: "ship-gate" });
    expect(
      decideAnswer(
        ship,
        input,
        { contentVersion: CV, findings: undefined, conditions: undefined },
        facts(),
      ).ok,
    ).toBe(true);
  });

  test("an option literally named own is answered as that option", () => {
    const r = openRequest({
      content: {
        ...content,
        allowOwnAnswer: true,
        options: [{ id: "own", label: "Mine", consequence: "c", recommended: false }],
      },
    });
    const d = decideAnswer(
      r,
      { optionId: "own", ownAnswer: "text", contentVersion: CV },
      { contentVersion: CV, findings: undefined, conditions: undefined },
      facts(),
    );
    expect(d.ok).toBe(true);
  });

  test("open findings refuse a gate approval, a closed report does not", () => {
    const gate = openRequest({ kind: "define-gate" });
    const input = { optionId: "a", contentVersion: CV };
    const refused = decideAnswer(
      gate,
      input,
      { contentVersion: CV, findings: openFinding, conditions: undefined },
      facts(),
    );
    expect(refused.ok ? "ok" : refused.error.code).toBe("open-findings");
    const fine = decideAnswer(
      gate,
      input,
      { contentVersion: CV, findings: { ran: true, findings: [] }, conditions: undefined },
      facts(),
    );
    expect(fine.ok).toBe(true);
  });
});

describe("decideAnswer conditions", () => {
  const unmet = domainError("no-spec-delta", "the change has no spec delta");
  const approve = (r: Request, findings: FindingsReport) =>
    decideAnswer(
      r,
      { optionId: "a", contentVersion: CV },
      { contentVersion: CV, findings, conditions: unmet },
      facts(),
    );

  test("open findings come before the conditions of a Define gate", () => {
    const gate = openRequest({ kind: "define-gate" });
    expect(approve(gate, openFinding)).toMatchObject({ error: { code: "open-findings" } });
    expect(approve(gate, { ran: false, findings: [] })).toMatchObject({
      error: { code: "gate-conditions-unmet", details: { code: "no-spec-delta" } },
    });
  });

  test("another gate is approved whatever the conditions say", () => {
    expect(approve(openRequest({ kind: "plan-gate" }), { ran: false, findings: [] }).ok).toBe(true);
  });
});

describe("decideAnswer trigger", () => {
  const ctx = { contentVersion: CV, findings: { ran: false, findings: [] }, conditions: undefined };
  const run = (r: Request) => {
    const d = decideAnswer(r, { optionId: "a", contentVersion: CV }, ctx, facts());
    if (!d.ok) throw new Error("expected ok");
    return d.value.inputs[0];
  };
  test("Gate answer carries gate", () => {
    const r = openRequest({ kind: "define-gate", round: 2 });
    expect(run(r)?.trigger).toEqual({ kind: "gate", id: `request:${rid}:round:2` });
  });
  test("Stuck and scope answers carry answer", () => {
    for (const kind of ["stuck", "scope-decision"] as const) {
      expect(run(openRequest({ kind }))?.trigger).toEqual({
        kind: "answer",
        id: `request:${rid}:answer`,
      });
    }
  });
  test("Questions carry no trigger", () => {
    expect(run(openRequest())).not.toHaveProperty("trigger");
  });
});

describe("option requiring notes", () => {
  const needing = openRequest({
    content: {
      ...content,
      options: [
        ...content.options,
        {
          id: "skip",
          label: "Skip",
          consequence: "leaves it",
          recommended: false,
          requiresNotes: true,
        },
      ],
    },
  });
  const run = (input: Parameters<typeof decideAnswer>[1], r: Request = needing) =>
    decideAnswer(
      r,
      input,
      { contentVersion: CV, findings: undefined, conditions: undefined },
      facts(),
    );

  test("without notes is invalid-answer; blank notes too", () => {
    for (const notes of [undefined, "", "  "]) {
      const d = run({
        optionId: "skip",
        contentVersion: CV,
        ...(notes === undefined ? {} : { notes }),
      });
      expect(d.ok ? "ok" : d.error.code).toBe("invalid-answer");
    }
  });

  test("with notes answers and keeps them", () => {
    const d = run({ optionId: "skip", notes: "accepted risk", contentVersion: CV });
    if (!d.ok) throw new Error("expected ok");
    expect(d.value.request.state).toMatchObject({
      answer: { optionId: "skip", notes: "accepted risk" },
    });
  });

  test("invalid-answer comes before request-closed", () => {
    const d = run({ optionId: "skip", contentVersion: CV }, { ...needing, state: closed.state });
    expect(d.ok ? "ok" : d.error.code).toBe("invalid-answer");
  });

  test("an option without the flag needs no notes", () => {
    expect(run({ optionId: "a", contentVersion: CV }).ok).toBe(true);
  });
});

describe("decideAnswer on a Shaping review", () => {
  const review = openRequest({ kind: "shaping-review" });
  const approve = (r: Request) =>
    decideAnswer(
      r,
      { optionId: "a", contentVersion: CV },
      { contentVersion: CV, findings: undefined, conditions: undefined },
      facts(),
    );

  test("approval plans no Input", () => {
    const d = approve(review);
    expect(d.ok && d.value.inputs).toEqual([]);
    expect(d.ok && d.value.request.state.stage).toBe("answered");
  });

  test("a review closed by Request changes is request-closed", () => {
    const d = approve({ ...review, state: { stage: "changes-requested", at: new Date(0) } });
    expect(d.ok ? "ok" : d.error.code).toBe("request-closed");
  });
});

test("Comments of an approval reach the asker", () => {
  const comments = [{ target: "requirement/d-1", label: "Per-IP cap", text: "Name the limit" }];
  const d = decideAnswer(
    openRequest({
      kind: "define-gate",
      content: {
        ...content,
        options: [{ id: "approve", label: "Approve", consequence: "c", recommended: false }],
      },
    }),
    { optionId: "approve", notes: "Good", comments, contentVersion: CV },
    { contentVersion: CV, findings: { ran: false, findings: [] }, conditions: undefined },
    facts(),
  );
  expect(d.ok && d.value.inputs.map((i) => i.text)).toEqual([
    "Chose: Approve\nNotes: Good\nPer-IP cap (requirement/d-1): Name the limit",
  ]);
});

test("Proposal on another kind", () => {
  const d = decideAnswer(
    openRequest(),
    { optionId: "a", proposal: [], contentVersion: CV },
    { contentVersion: CV, findings: undefined, conditions: undefined },
    facts(),
  );
  expect(d.ok ? "ok" : d.error.code).toBe("invalid-answer");
});

describe("decideAnswer on a Plan gate", () => {
  const planGate = openRequest({
    kind: "plan-gate",
    content: {
      ...content,
      options: [{ id: "approve", label: "Approve", consequence: "c", recommended: false }],
    },
  });
  const approve = (r: Request, plan: Parameters<typeof decideAnswer>[2]["plan"]) =>
    decideAnswer(
      r,
      { optionId: "approve", notes: "Good", proposal: [], contentVersion: CV },
      {
        contentVersion: CV,
        findings: { ran: false, findings: [] },
        conditions: undefined,
        ...(plan === undefined ? {} : { plan }),
      },
      facts(),
    );

  test("edits are accepted and their lines come before the notes", () => {
    const d = approve(planGate, { changes: ["api: Difficulty: high"] });
    expect(d.ok && d.value.inputs.map((i) => i.text)).toEqual([
      "Chose: Approve\napi: Difficulty: high\nNotes: Good",
    ]);
  });

  test("a refused plan is gate-conditions-unmet with its code and reasons", () => {
    const refusal = domainError("plan-not-ready", "the plan cannot be built", { issues: ["gap"] });
    expect(approve(planGate, { refusal })).toMatchObject({
      ok: false,
      error: {
        code: "gate-conditions-unmet",
        message: "the plan cannot be built",
        details: { code: "plan-not-ready", details: { issues: ["gap"] } },
      },
    });
  });

  test("edits on a Ship gate are invalid-answer", () => {
    const d = approve({ ...planGate, kind: "ship-gate" }, undefined);
    expect(d.ok ? "ok" : d.error.code).toBe("invalid-answer");
  });
});
