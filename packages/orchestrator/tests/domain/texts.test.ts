import { expect, test } from "bun:test";
import {
  noticeText,
  relayText,
  routeNudgeText,
  runFailedText,
  unavailableText,
} from "../../src/domain/texts.ts";

test("relay text carries ids and kind, not a summary", () => {
  const text = relayText({ kind: "report-blocked", changeId: "c1", reportId: "r1" });
  expect(text).toContain("report-blocked");
  expect(text).toContain("c1");
  expect(text).toContain("r1");
});

test("notice and failure texts", () => {
  expect(noticeText("change.started", { change: "c1" })).toContain("c1");
  expect(unavailableText("no-credential")).toContain("credential");
  expect(unavailableText("not-in-pool")).not.toBe(unavailableText("unknown-provider"));
  expect(runFailedText.length).toBeGreaterThan(0);
});

test("the route nudge offers routing or asking, one sentence per message", () => {
  expect(routeNudgeText(["msg-1", "msg-2"])).toBe(
    "Route message msg-1 with route_message, or ask with ask_clarification. " +
      "Route message msg-2 with route_message, or ask with ask_clarification.",
  );
});
