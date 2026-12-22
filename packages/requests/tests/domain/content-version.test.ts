import { describe, expect, test } from "bun:test";
import { contentVersion } from "../../src/domain/content-version.ts";
import type { EvidenceResolution } from "../../src/domain/request.ts";

const res = (kind: "requirement" | "change" | "session", id: string, v: number) =>
  ({
    reference: { kind, id, version: 1 },
    status: "current",
    currentVersion: v,
  }) satisfies EvidenceResolution;

describe("contentVersion", () => {
  test("format is revision then evidence in order", () => {
    expect(contentVersion(2, [res("requirement", "r1", 3), res("requirement", "r2", 4)])).toBe(
      "2|requirement/r1@3,requirement/r2@4",
    );
  });
  test("a requirement version changes the string", () => {
    expect(contentVersion(1, [res("requirement", "r1", 3)])).not.toBe(
      contentVersion(1, [res("requirement", "r1", 4)]),
    );
  });
  test("change and session versions do not", () => {
    const a = [res("requirement", "r1", 3), res("change", "c1", 1), res("session", "s1", 1)];
    const b = [res("requirement", "r1", 3), res("change", "c1", 9), res("session", "s1", 9)];
    expect(contentVersion(1, a)).toBe(contentVersion(1, b));
  });
  test("revision changes it", () => {
    expect(contentVersion(1, [])).not.toBe(contentVersion(2, []));
  });
  test("a missing item contributes missing", () => {
    const r: EvidenceResolution = {
      reference: { kind: "unit", id: "u1", version: 1 },
      status: "missing",
    };
    expect(contentVersion(1, [r])).toBe("1|unit/u1@missing");
  });
  test("a changed item uses its current version", () => {
    const r: EvidenceResolution = {
      reference: { kind: "requirement", id: "r1", version: 1 },
      status: "changed",
      currentVersion: 5,
    };
    expect(contentVersion(1, [r])).toBe("1|requirement/r1@5");
  });
});
