import { describe, expect, test } from "bun:test";
import { claimSupport } from "../../src/domain/claims.ts";
import type { EvidenceResolution } from "../../src/domain/request.ts";

const doc = { kind: "document", id: "d1", version: 1 } as const;
const unit = { kind: "unit", id: "u1", version: 1 } as const;
const resolutions: EvidenceResolution[] = [
  { reference: doc, status: "current", currentVersion: 1 },
  { reference: unit, status: "missing" },
];

describe("claimSupport", () => {
  test("a resolvable document supports the claim", () => {
    expect(claimSupport([{ text: "a", evidence: [doc] }], resolutions)[0]?.support).toBe(
      "supported",
    );
  });
  test("a changed document still supports", () => {
    const changed: EvidenceResolution[] = [
      { reference: doc, status: "changed", currentVersion: 2 },
    ];
    expect(claimSupport([{ text: "a", evidence: [doc] }], changed)[0]?.support).toBe("supported");
  });
  test("no evidence is unsupported", () => {
    expect(claimSupport([{ text: "a", evidence: [] }], resolutions)[0]?.support).toBe(
      "unsupported",
    );
  });
  test("one missing reference is unsupported", () => {
    expect(claimSupport([{ text: "a", evidence: [doc, unit] }], resolutions)[0]?.support).toBe(
      "unsupported",
    );
  });
});
