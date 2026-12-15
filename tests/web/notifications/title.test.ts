import { expect, test } from "bun:test";
import { badgedTitle } from "../../../apps/web/src/lib/features/notifications/domain.ts";

test("Title gains the count prefix", () => {
  expect(badgedTitle("Project settings", 1)).toBe("(1) Project settings");
});

test("Old prefix is replaced and removed at zero", () => {
  expect(badgedTitle("(3) X", 0)).toBe("X");
  expect(badgedTitle("(3) X", 2)).toBe("(2) X");
});

test("Empty base falls back to livespec", () => {
  expect(badgedTitle("", 2)).toBe("(2) livespec");
});
