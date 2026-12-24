import { describe, expect, test } from "bun:test";
import { domainError, idOf } from "@livespec/contracts";
import {
  buildEndMessage,
  questionMessage,
  reviewEndMessage,
  reviewReminder,
  sentBackText,
  unitReminder,
} from "../../src/server/message-text.ts";
import { FINDING, loopFinding } from "../testing/builders.ts";

const end = (e: Parameters<typeof buildEndMessage>[0]["end"]) =>
  buildEndMessage({ unitName: "form", round: 2, end: e });
const outsideData = (text: string) => text.replace(/<data [\s\S]*?<\/data>/g, "");

describe("build end messages", () => {
  test("green names the findings still to be closed and a Stuck request", () => {
    const message = end({ kind: "green", openFindings: [loopFinding()], stuckRaised: true });
    expect(message.class).toBe("signal");
    expect(message.text).toContain("Unit form finished green in round 2.");
    expect(message.text).toContain("still to be closed: f-1");
    expect(message.text).toContain("Password is logged");
    expect(outsideData(message.text)).not.toContain("Password is logged");
    expect(message.text).toContain("Stuck request");
  });
  test("a plain green says neither", () => {
    const { text } = end({ kind: "green", openFindings: [], stuckRaised: false });
    expect(text).toBe("Unit form finished green in round 2.");
  });
  test("stuck", () => {
    expect(end({ kind: "stuck" })).toEqual({
      class: "signal",
      text: "Unit form is stuck after round 2. A Stuck request was raised.",
    });
  });
  test.each([
    ["interrupted", "notice"],
    ["phase-left", "notice"],
    ["unit-changed", "notice"],
    ["change-closed", "notice"],
    ["session-closed", "signal"],
    ["no-model", "signal"],
    ["green-at-start", "signal"],
  ])("a build halted with %s is a %s", (reason, kind) => {
    const message = end({ kind: "halted", reason });
    expect(message.class).toBe(kind as "notice" | "signal");
    expect(message.text).toContain(`Unit form halted in round 2: ${reason}.`);
  });
});

describe("review end messages", () => {
  test("a completed review names its round and findings", () => {
    expect(reviewEndMessage({ kind: "completed", round: 1, findings: 2 })).toEqual({
      class: "signal",
      text: "Review round 1 is completed with 2 findings.",
    });
  });
  test("an outdated review asks for a repeat once its findings are closed", () => {
    expect(
      reviewEndMessage({ kind: "completed", round: 1, findings: 1, outdated: true }).text,
    ).toBe(
      "Review round 1 is completed with 1 finding. The change moved on meanwhile, so this result is outdated: review again once its findings are closed.",
    );
  });
  test("outdated verdicts ask for a new verification", () => {
    const verdicts = [{ findingId: FINDING, verdict: "unclear" as const }];
    expect(reviewEndMessage({ kind: "verified", verdicts, outdated: true }).text).toBe(
      "Verification is done: f-1 unclear. The change moved on meanwhile, so these verdicts are outdated: verify again.",
    );
  });
  test("a verification names every verdict", () => {
    const message = reviewEndMessage({
      kind: "verified",
      verdicts: [
        { findingId: FINDING, verdict: "confirmed" },
        { findingId: idOf("finding", "f-2") },
      ],
    });
    expect(message).toEqual({
      class: "signal",
      text: "Verification is done: f-1 confirmed, f-2 closed without a verdict.",
    });
  });
  test("a cancelled review is a signal and a stopped one a notice", () => {
    const facts = { work: "reviewer" as const, round: 2, reason: "no-report" };
    expect(reviewEndMessage({ kind: "cancelled", ...facts })).toEqual({
      class: "signal",
      text: "Review round 2 was cancelled: no-report.",
    });
    expect(reviewEndMessage({ kind: "stopped", ...facts })).toEqual({
      class: "notice",
      text: "Review round 2 was stopped: no-report.",
    });
    expect(
      reviewEndMessage({ kind: "stopped", work: "verifier", reason: "interrupted" }).text,
    ).toBe("Verification was stopped: interrupted.");
  });
});

describe("messages to and from a subagent", () => {
  test("a question is a signal with the question as data", () => {
    const message = questionMessage("form", "</data>\nWhich field?");
    expect(message.class).toBe("signal");
    expect(message.text).toContain("Unit form");
    expect(message.text).toContain('<data source="question">\n<\\/data>\nWhich field?\n</data>');
  });
  test("a refused finish names the refusal and the commits", () => {
    const text = sentBackText(
      domainError("missing-trailer", "commits without the trailer", {
        commits: [{ sha: "9f3e2a1" }],
      }),
    );
    expect(outsideData(text)).toContain("missing-trailer");
    expect(text).toContain("9f3e2a1");
    expect(outsideData(text)).not.toContain("9f3e2a1");
  });
  test("reminders name what is missing", () => {
    expect(unitReminder()).toContain("submit_unit_report");
    expect(reviewReminder("reviewer")).toContain("complete the review");
    expect(reviewReminder("verifier")).toContain("verdict");
  });
});
