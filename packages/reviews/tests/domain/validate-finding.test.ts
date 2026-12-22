import { describe, expect, test } from "bun:test";
import { validateFindings } from "../../src/domain/validate-finding.ts";

const item = (patch: Record<string, unknown> = {}) => ({
  severity: "major",
  category: "defect",
  title: "t",
  location: { kind: "file", path: "src/a.ts", line: 3 },
  evidence: "e",
  fix: "f",
  ...patch,
});
const at = (path: string) => item({ location: { kind: "file", path } });

describe("validateFindings", () => {
  test("a bad item is refused alone, with its index and field", () => {
    const out = validateFindings([item(), item({ evidence: "" }), item()]);
    expect(out.valid.map((v) => v.index)).toEqual([0, 2]);
    expect(out.refused).toEqual([
      {
        index: 1,
        code: "invalid-finding",
        issues: [{ path: "evidence", message: expect.any(String) }],
      },
    ]);
  });
  test("paths are normalised and bounded", () => {
    const out = validateFindings([
      at("./src/a.ts"),
      at("/etc/passwd"),
      at("../x.ts"),
      at("a/../b"),
    ]);
    expect(out.valid[0]?.value.location).toEqual({ kind: "file", path: "src/a.ts" });
    expect(out.refused.map((r) => [r.index, r.issues?.[0]?.path])).toEqual([
      [1, "location.path"],
      [2, "location.path"],
      [3, "location.path"],
    ]);
  });
  test("unknown severity and category are refused", () => {
    const out = validateFindings([item({ severity: "huge" }), item({ category: "x" })]);
    expect(out.refused.map((r) => r.issues?.[0]?.path)).toEqual(["severity", "category"]);
  });
  test("reference locations and non-objects", () => {
    const ref = item({ location: { kind: "reference", ref: "ref:req/r-3" } });
    const out = validateFindings([ref, "x", item({ location: { kind: "reference", ref: "" } })]);
    expect(out.valid[0]?.value.location).toEqual({ kind: "reference", ref: "ref:req/r-3" });
    expect(out.refused.map((r) => r.index)).toEqual([1, 2]);
  });
  test("a bad line is refused", () => {
    const out = validateFindings([item({ location: { kind: "file", path: "a.ts", line: 0 } })]);
    expect(out.refused[0]?.issues?.[0]?.path).toBe("location.line");
  });
});
