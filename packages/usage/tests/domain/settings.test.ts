import { expect, test } from "bun:test";
import { DEFAULT_USAGE_SETTINGS, validateUsageSettings } from "../../src/domain/settings.ts";

test("default retention is 92 days", () => {
  expect(DEFAULT_USAGE_SETTINGS).toEqual({ retentionDays: 92 });
});

test("accepts the bounds 1 and 3650", () => {
  for (const retentionDays of [1, 3650]) {
    expect(validateUsageSettings({ retentionDays })).toEqual({
      ok: true,
      value: { retentionDays },
    });
  }
});

test("a refused retention names retentionDays", () => {
  const r = validateUsageSettings({ retentionDays: 0 });
  expect(!r.ok && r.error.details.issues.map((i) => i.path)).toEqual(["retentionDays"]);
  expect(!r.ok && r.error.message).toStartWith("invalid settings: retentionDays: ");
});

test("refuses 0, 3651, 1.5, strings and non-objects", () => {
  for (const raw of [
    { retentionDays: 0 },
    { retentionDays: 3651 },
    { retentionDays: 1.5 },
    { retentionDays: "9" },
    null,
    5,
    {},
  ]) {
    const r = validateUsageSettings(raw);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe("invalid-settings");
  }
});
