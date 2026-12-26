import { expect, test } from "bun:test";
import { redirectOptions } from "../../../apps/web/src/lib/features/chat/domain/redirect-options.ts";

const at = "2026-12-08T00:00:00.000Z";
const disabled = (decision: "reply" | "command" | "attach" | "shape") =>
  redirectOptions({ decision, at })
    .filter((o) => o.disabled)
    .map((o) => o.id);

test("Current routing is disabled", () => {
  expect(disabled("shape")).toEqual(["new-shaping", "add-shaping"]);
  expect(disabled("reply")).toEqual(["answer"]);
  expect(disabled("attach")).toEqual([]);
});

test("option labels", () => {
  expect(redirectOptions({ decision: "command", at }).map((o) => o.label)).toEqual([
    "Send to change…",
    "Open a Shaping",
    "Add to Shaping…",
    "Just answer",
  ]);
});

test("Just answer while a question is open", () => {
  const waiting = redirectOptions({ decision: "reply", at }, true);
  expect(waiting.filter((o) => o.disabled)).toEqual([]);
  expect(disabled("reply")).toEqual(["answer"]);
});
