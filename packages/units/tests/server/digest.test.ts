import { describe, expect, test } from "bun:test";
import { contractOf, REQ_A } from "../testing/builders.ts";
import { sha256Digest } from "../../src/server/digest.ts";

describe("sha256Digest", () => {
  test("is a 64-char hex SHA-256", () => {
    expect(sha256Digest(contractOf())).toMatch(/^[0-9a-f]{64}$/);
  });

  test("the same contract has the same digest, whatever the key order", () => {
    const a = contractOf();
    const b = {
      verify: a.verify,
      depends: a.depends,
      files: a.files,
      scenarios: [{ name: "ok", requirementId: REQ_A }],
      covers: a.covers,
    };
    expect(sha256Digest(b)).toBe(sha256Digest(a));
  });

  test("Classification does not change the digest", () => {
    // Classification is not part of UnitContract: extra fields never reach the digest.
    const base = contractOf();
    const withClassification = {
      ...base,
      difficulty: "high",
      tags: ["frontend"],
      buildMode: "inline",
    };
    expect(sha256Digest(withClassification)).toBe(sha256Digest(base));
  });

  test("a contract change changes the digest", () => {
    expect(sha256Digest(contractOf({ files: ["src/b.ts"] }))).not.toBe(sha256Digest(contractOf()));
  });
});
