import { describe, expect, test } from "bun:test";
import { redactPath, redactSecrets, secretForms } from "../../src/domain/redact.ts";

describe("redactSecrets", () => {
  test("the longer of two overlapping secrets wins", () => {
    const secrets = ["s3cret-value", "Bearer s3cret-value"];
    expect(redactSecrets("Bearer s3cret-value, s3cret-value", secrets)).toBe(
      "[redacted], [redacted]",
    );
  });

  test("partly overlapping secrets leave no part of either", () => {
    expect(redactSecrets("<abcdefghijkl>", ["abcdefgh", "efghijkl"])).toBe("<[redacted]>");
  });

  test("overlapping occurrences of one secret go whole", () => {
    expect(redactSecrets("abababababX", ["abababab"])).toBe("[redacted]X");
  });

  test("secrets that only touch are replaced one by one", () => {
    expect(redactSecrets("abcdefghijklmnop", ["abcdefgh", "ijklmnop"])).toBe(
      "[redacted][redacted]",
    );
  });

  test("a value shorter than 8 characters is left alone", () => {
    expect(redactSecrets("true 1234567 12345678", ["true", "", "1234567", "12345678"])).toBe(
      "true 1234567 [redacted]",
    );
  });
});

describe("secretForms", () => {
  test("a secret inside one form of the working directory is known in every form", () => {
    expect(secretForms(["/link/k.pem", "token-value", "/linked/x"], ["/link", "/real/"])).toEqual([
      "/link/k.pem",
      "/real/k.pem",
      "token-value",
      "/linked/x",
    ]);
  });
});

describe("redactPath", () => {
  test("a secret inside cwd is matched without cwd up to a path boundary", () => {
    const secrets = ["/long/cwd/a", "/long/cwd/keys/"];
    const paths = ["apps/x.ts", "a", "a/x.ts", "keys/a.ts"];
    expect(paths.map((path) => redactPath(path, ["/long/cwd"], secrets))).toEqual([
      "apps/x.ts",
      "[redacted]",
      "[redacted]/x.ts",
      "[redacted]a.ts",
    ]);
  });
});
