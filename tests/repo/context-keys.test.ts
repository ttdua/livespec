import { expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { contextKey } from "../../packages/changes/src/server/brief-main-session.ts";
import { isContextInputKey } from "../../packages/session-pool/src/server/effort-context.ts";
import {
  shapingContextKey,
  shapingSourceKey,
} from "../../packages/session-pool/src/server/shaping-sessions.ts";

const SHAPING = idOf("shaping", "s-1");

// The session pool must not import @livespec/changes, so the key formats are pinned here.
test("the pool recognises the context keys its producers write", () => {
  const change = contextKey(idOf("change", "c-1"));
  expect(isContextInputKey(change)).toBe(true);
  // A successor's own context.
  expect(isContextInputKey(`${change}:ses-2`)).toBe(true);
  const numbered = shapingContextKey(SHAPING, idOf("session", "ses-1"), 2);
  expect(numbered).toBe("shaping:s-1:context:ses-1:2");
  expect(isContextInputKey(numbered)).toBe(true);
  // Written before the sources were numbered.
  expect(isContextInputKey("shaping:s-1:context:ses-1")).toBe(true);
});

test("the pool does not take other Input keys for context keys", () => {
  expect(isContextInputKey("change:c-1:notes")).toBe(false);
  expect(isContextInputKey("user:instruction")).toBe(false);
  expect(shapingSourceKey(SHAPING, 2)).toBe("shaping:s-1:source:2");
  expect(isContextInputKey(shapingSourceKey(SHAPING, 2))).toBe(false);
});
