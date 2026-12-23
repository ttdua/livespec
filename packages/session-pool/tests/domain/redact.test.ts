import { describe, expect, test } from "bun:test";
import { redactSecrets } from "../../src/domain/redact.ts";

describe("redactSecrets", () => {
  test("the longer of two overlapping secrets wins", () => {
    const secrets = ["s3cret-value", "Bearer s3cret-value"];
    expect(redactSecrets("Bearer s3cret-value, s3cret-value", secrets)).toBe(
      "[redacted], [redacted]",
    );
  });

  test("a value shorter than 8 characters is left alone", () => {
    expect(redactSecrets("true 1234567 12345678", ["true", "", "1234567", "12345678"])).toBe(
      "true 1234567 [redacted]",
    );
  });
});
