import { expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { contextKey } from "../../packages/changes/src/server/start.ts";
import { isContextInputKey } from "../../packages/session-pool/src/server/effort-context.ts";
import { shapingContextKey } from "../../packages/session-pool/src/server/shaping-sessions.ts";

// The session pool must not import @livespec/changes, so the key formats are pinned here.
test("the pool recognises the context keys its producers write", () => {
  expect(isContextInputKey(contextKey(idOf("change", "c-1")))).toBe(true);
  expect(
    isContextInputKey(shapingContextKey(idOf("shaping", "s-1"), idOf("session", "ses-1"))),
  ).toBe(true);
});

test("the pool does not take other Input keys for context keys", () => {
  expect(isContextInputKey("change:c-1:notes")).toBe(false);
  expect(isContextInputKey("user:instruction")).toBe(false);
});
