import { expect, test } from "bun:test";
import {
  checkText,
  commandLine,
  effortsText,
  sourcedText,
  usageText,
} from "../../../apps/web/src/lib/features/settings/domain/format.ts";

const at = new Date("2026-12-01T10:00:00Z");

test("an ok check names the number of models offered", () => {
  expect(checkText({ ok: true, at }, 2)).toBe("ok · 2 models");
  expect(checkText({ ok: true, at }, 1)).toBe("ok · 1 model");
});

test("a failed check names its code and the agent's message", () => {
  const failed = { ok: false, at, code: "start-failed", message: "no broken-acp" } as const;
  expect(checkText(failed, 0)).toBe("start-failed: no broken-acp");
});

test("a runtime without a check says so", () => {
  expect(checkText(null, 0)).toBe("not checked");
});

test("a command is shown with its arguments", () => {
  expect(commandLine({ command: "goose", args: ["acp"] })).toBe("goose acp");
});

test("a set value names its source and an unset one is not set", () => {
  expect(sourcedText("broad", "decider")).toBe("broad (decider)");
  expect(sourcedText(0.9, "user")).toBe("0.9 (user)");
  expect(sourcedText(false, "seed")).toBe("no (seed)");
  expect(sourcedText(true, "measured")).toBe("yes (measured)");
  expect(sourcedText(3, null)).toBe("3");
  expect(sourcedText(null, "user")).toBe("not set");
  expect(sourcedText(undefined, null)).toBe("not set");
});

test("offered efforts are listed, and none is not set", () => {
  expect(effortsText(["low", "high"])).toBe("low, high");
  expect(effortsText([])).toBe("not set");
});

test("a model is used, or not used with its reason", () => {
  expect(usageText({ used: true, reason: null })).toBe("Used");
  expect(usageText({ used: false, reason: "runtime-off" })).toBe("Not used: runtime off");
  expect(usageText({ used: false, reason: "check-failed" })).toBe("Not used: check failed");
  expect(usageText({ used: false, reason: "not-checked" })).toBe("Not used: not checked");
  expect(usageText({ used: false, reason: "not-offered" })).toBe("Not used: no longer offered");
  expect(usageText({ used: false, reason: "disabled" })).toBe("Not used: disabled");
  expect(usageText({ used: false, reason: "no-tier" })).toBe("Not used: no tier");
  expect(usageText({ used: false, reason: null })).toBe("Not used");
});
