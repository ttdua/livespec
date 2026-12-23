import { expect, test } from "bun:test";
import { invalidPrice, invalidUsageSettings } from "../../src/domain/issues.ts";

test("invalidPrice keeps the code and lists path: message pairs", () => {
  const e = invalidPrice([
    { path: "rates.input", message: "must be a finite number of at least 0" },
    { path: "rates.output", message: "must be a finite number of at least 0" },
  ]);
  expect(e.code).toBe("invalid-price");
  expect(e.message).toBe(
    "invalid price: rates.input: must be a finite number of at least 0; rates.output: must be a finite number of at least 0",
  );
  expect(e.details.issues).toHaveLength(2);
});

test("invalidUsageSettings keeps the code and names the path", () => {
  const e = invalidUsageSettings([{ path: "retentionDays", message: "must be an integer 1-3650" }]);
  expect(e.code).toBe("invalid-settings");
  expect(e.message).toBe("invalid settings: retentionDays: must be an integer 1-3650");
  expect(e.details.issues).toEqual([
    { path: "retentionDays", message: "must be an integer 1-3650" },
  ]);
});
