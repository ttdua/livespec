import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { reviewContent } from "../../src/domain/review-content.ts";
import type { Brief, Finding } from "../../src/domain/shaping.ts";
import { NOW, noChangeBrief, proposed } from "./testkit.ts";

const login = idOf("change", "c-1");
const finding = (over: Partial<Finding> = {}): Finding => ({
  seq: 1,
  claim: "the cap is missing",
  status: "confirmed",
  evidence: [],
  round: 1,
  recordedAt: NOW,
  ...over,
});
const briefOf = (over: Partial<Brief> = {}): Brief => ({
  decisions: [],
  changes: [],
  amendments: [],
  ...over,
});
const contentOf = (over: Partial<Parameters<typeof reviewContent>[0]> = {}) =>
  reviewContent({
    title: "Rate limits",
    round: 1,
    brief: briefOf({ changes: [proposed("rate-limit")] }),
    findings: [],
    changeNames: new Map([[login, "add-login"]]),
    ...over,
  });

describe("review request content", () => {
  test("Briefing holds the brief and the findings", () => {
    const content = contentOf({
      brief: briefOf({
        decisions: ["keep the default at 100"],
        changes: [
          proposed("rate-limit", { covers: [12, 14] }),
          proposed("per-ip-cap", {
            priority: "high",
            affected: ["spec:api", "spec:ui"],
            constraints: ["no new table", "no downtime"],
            openQuestions: ["which header?"],
            dependsOn: [{ proposed: 0 }, { change: login }],
          }),
        ],
        amendments: [{ changeId: login, note: "also cover #10", covers: [10] }],
      }),
      findings: [finding(), finding({ seq: 2, claim: "IPv6 is capped", status: "unclear" })],
    });
    expect(content).toEqual({
      ask: 'Approve the brief of Shaping "Rate limits"?',
      whyNow: "Round 1: the brief proposes 2 changes and amends 1",
      briefing: [
        "Decision: keep the default at 100",
        [
          "Change rate-limit (normal): intent of rate-limit",
          "Scope: scope",
          "Out of scope: none",
          "Covers: #12, #14",
        ].join("\n"),
        [
          "Change per-ip-cap (high): intent of per-ip-cap",
          "Scope: scope",
          "Out of scope: none",
          "Affects: spec:api, spec:ui",
          "Constraints: no new table; no downtime",
          "Open questions: which header?",
          "Depends on: rate-limit, add-login",
        ].join("\n"),
        "Amend add-login: also cover #10\nCovers: #10",
        "Finding (confirmed): the cap is missing",
        "Finding (unclear): IPv6 is capped",
      ],
    });
  });

  test("No-change brief", () => {
    const content = contentOf({
      round: 3,
      brief: { ...noChangeBrief(), noChangeReason: "already fixed by add-login" },
    });
    expect(content).toEqual({
      ask: 'Close Shaping "Rate limits" without a change?',
      whyNow: "Round 3: the brief proposes no change",
      briefing: ["No change: already fixed by add-login"],
    });
  });

  test("Title with a line break", () => {
    expect(contentOf({ title: "Rate\r\n \tlimits" }).ask).toBe(
      'Approve the brief of Shaping "Rate limits"?',
    );
    expect(contentOf({ title: "\nRate" }).ask).toBe('Approve the brief of Shaping " Rate"?');
    expect(contentOf({ title: "Rate\nlimits", brief: noChangeBrief() }).ask).toBe(
      'Close Shaping "Rate limits" without a change?',
    );
  });

  test("one proposed change is counted in the singular", () => {
    expect(contentOf().whyNow).toBe("Round 1: the brief proposes 1 change and amends 0");
  });

  test("an existing change without a name is shown by its id", () => {
    const { briefing } = contentOf({
      brief: briefOf({
        changes: [proposed("rate-limit", { dependsOn: [{ change: login }] })],
        amendments: [{ changeId: login, note: "n", covers: [] }],
      }),
      changeNames: new Map(),
    });
    expect(briefing[0]).toEndWith("\nDepends on: c-1");
    expect(briefing[1]).toBe("Amend c-1: n");
  });

  test("text with line breaks is kept in the briefing", () => {
    const long = "x".repeat(50_000);
    const { briefing } = contentOf({
      brief: briefOf({
        decisions: ["first\nsecond", long],
        amendments: [{ changeId: login, note: "a\r\nb", covers: [] }],
      }),
    });
    expect(briefing).toEqual([
      "Decision: first\nsecond",
      `Decision: ${long}`,
      "Amend add-login: a\r\nb",
    ]);
  });
});
