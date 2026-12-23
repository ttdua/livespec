import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { findingOf, roundOf } from "../testing/builders.ts";
import {
  answerDecision,
  awaitingFollowUp,
  decisionReason,
  decisionRefusal,
  findingDecisionContent,
  recordFollowUp,
} from "../../src/domain/decision.ts";
import type { FindingDecision } from "../../src/domain/finding.ts";

const round = roundOf("r1");
const q1 = idOf("request", "q1");
const AT = "2026-12-25T10:00:00.000Z";
const api = idOf("unit", "api");
const units = [{ unitId: api, files: ["src/a.ts"] }];
const pending: FindingDecision = {
  n: 1,
  requestId: q1,
  reason: "outside the rate-limit scope",
  changeName: "limit-later",
  shapingTitle: "Limit later",
  state: "pending",
};
const withPending = findingOf("f1", round, { decisions: [pending] });
const consequences = {
  "fix-here": "reopens a unit",
  "new-change": "creates a change",
  shaping: "opens a Shaping",
  skip: "leaves it",
};

describe("findingDecisionContent", () => {
  test("ask, four labelled options, skip requires notes, blocking", () => {
    const content = findingDecisionContent(
      { title: "Missing guard", reason: "r", consequences, recommended: "new-change" },
      idOf("session", "s1"),
    );
    expect(content.kind).toBe("scope-decision");
    expect(content.ask).toBe("Finding: Missing guard");
    expect(content.whyNow).toBe("r");
    expect(content.ifNotAnswered).toEqual({
      blocking: true,
      onLater: "the finding stays open and blocks the phase",
    });
    expect(content.options).toEqual([
      {
        id: "fix-here",
        label: "Fix in this change",
        consequence: "reopens a unit",
        recommended: false,
        requiresNotes: false,
      },
      {
        id: "new-change",
        label: "New change",
        consequence: "creates a change",
        recommended: true,
        requiresNotes: false,
      },
      {
        id: "shaping",
        label: "Open a Shaping",
        consequence: "opens a Shaping",
        recommended: false,
        requiresNotes: false,
      },
      {
        id: "skip",
        label: "Skip",
        consequence: "leaves it",
        recommended: false,
        requiresNotes: true,
      },
    ]);
    expect(content.asker).toBe(idOf("session", "s1"));
  });

  test("no main session opens without an asker", () => {
    const content = findingDecisionContent({ title: "t", reason: "r", consequences });
    expect("asker" in content).toBe(false);
  });
});

describe("decisionRefusal", () => {
  test("closed, pending and awaiting follow-up are refused; otherwise open", () => {
    expect(decisionRefusal(findingOf("f1", round))).toBeUndefined();
    const closed = findingOf("f1", round, {
      disposition: { kind: "rejected", reason: "x", by: "agent", at: AT },
    });
    expect(decisionRefusal(closed)).toBe("finding-closed");
    expect(decisionRefusal(withPending)).toBe("decision-pending");
    const answered = findingOf("f1", round, {
      decisions: [{ ...pending, state: { answered: "shaping" } }],
    });
    expect(decisionRefusal(answered)).toBe("decision-pending");
    const withdrawn = findingOf("f1", round, { decisions: [{ ...pending, state: "withdrawn" }] });
    expect(decisionRefusal(withdrawn)).toBeUndefined();
  });
});

describe("decisionReason", () => {
  test("holds the agent's reason and the user's notes when given", () => {
    expect(decisionReason("r", undefined)).toBe("r");
    expect(decisionReason("r", "  ")).toBe("r");
    expect(decisionReason("r", "n")).toBe("r\n\nUser notes: n");
  });
});

describe("answerDecision", () => {
  const ctx = { at: AT, units };

  test("an unknown or settled request changes nothing", () => {
    expect(answerDecision(withPending, idOf("request", "q9"), "withdrawn", ctx)).toBeUndefined();
    const settled = findingOf("f1", round, { decisions: [{ ...pending, state: "withdrawn" }] });
    expect(answerDecision(settled, q1, { option: "skip", notes: "n" }, ctx)).toBeUndefined();
  });

  test("withdrawal clears the pending decision; the finding stays open", () => {
    const out = answerDecision(withPending, q1, "withdrawn", ctx);
    expect(out?.followUp).toBe(false);
    expect(out?.finding.decisions[0]?.state).toBe("withdrawn");
    expect(out?.finding.disposition).toBeUndefined();
  });

  test("fix-here records the choice and re-routes to the unit of its file", () => {
    const out = answerDecision(withPending, q1, { option: "fix-here" }, ctx);
    expect(out?.finding.choice).toBe("fix-here");
    expect(out?.finding.route).toEqual({ kind: "reopen-unit", unitId: api });
    expect(out?.finding.decisions[0]?.state).toEqual({ answered: "fix-here" });
    expect(out?.finding.disposition).toBeUndefined();
    const elsewhere = answerDecision(
      withPending,
      q1,
      { option: "fix-here" },
      { at: AT, units: [] },
    );
    expect(elsewhere?.finding.route).toEqual({ kind: "fix-here" });
  });

  test("skip closes rejected by the user with reason and notes", () => {
    const out = answerDecision(withPending, q1, { option: "skip", notes: "accepted risk" }, ctx);
    expect(out?.followUp).toBe(false);
    expect(out?.finding.choice).toBe("skip");
    expect(out?.finding.disposition).toEqual({
      kind: "rejected",
      by: "user",
      at: AT,
      reason: "outside the rate-limit scope\n\nUser notes: accepted risk",
    });
    expect(out?.finding.itemVersion).toBe(withPending.itemVersion + 1);
  });

  test("new-change and shaping record the answer and ask for the follow-up", () => {
    for (const option of ["new-change", "shaping"] as const) {
      const out = answerDecision(withPending, q1, { option, notes: "n" }, ctx);
      expect(out?.followUp).toBe(true);
      expect(out?.finding.decisions[0]?.state).toEqual({ answered: option, notes: "n" });
      expect(out?.finding.disposition).toBeUndefined();
      expect(out?.finding.itemVersion).toBe(withPending.itemVersion);
      expect(awaitingFollowUp(out?.finding ?? withPending)?.requestId).toBe(q1);
    }
  });

  test("an answer on a closed finding is recorded and changes nothing else", () => {
    const disposition = {
      kind: "fixed" as const,
      reason: "",
      by: "agent" as const,
      at: AT,
      evidence: { commit: "c2" },
    };
    const closed = { ...withPending, disposition };
    const out = answerDecision(closed, q1, { option: "new-change" }, ctx);
    expect(out?.followUp).toBe(false);
    expect(out?.finding.decisions[0]?.state).toEqual({ answered: "new-change" });
    expect(out?.finding.disposition).toEqual(disposition);
    expect(out?.finding.choice).toBeUndefined();
  });
});

describe("recordFollowUp", () => {
  const answered = findingOf("f1", round, {
    decisions: [{ ...pending, state: { answered: "new-change", notes: "n" } }],
  });
  const c12 = idOf("change", "c12");

  test("closes new-change by the user with reason and notes", () => {
    const out = recordFollowUp(answered, { kind: "new-change", changeId: c12 }, AT);
    expect(out?.disposition).toEqual({
      kind: "new-change",
      changeId: c12,
      by: "user",
      at: AT,
      reason: "outside the rate-limit scope\n\nUser notes: n",
    });
    expect(out?.itemVersion).toBe(answered.itemVersion + 1);
    expect(out && awaitingFollowUp(out)).toBeUndefined();
  });

  test("records nothing on a closed finding or without an answered follow-up", () => {
    const closed = {
      ...answered,
      disposition: { kind: "rejected" as const, reason: "x", by: "agent" as const, at: AT },
    };
    expect(recordFollowUp(closed, { kind: "new-change", changeId: c12 }, AT)).toBeUndefined();
    const shaping = idOf("shaping", "s1");
    expect(recordFollowUp(withPending, { kind: "needs-shaping", shapingId: shaping }, AT)).toBe(
      undefined,
    );
  });
});
