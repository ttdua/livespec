import { describe, expect, test } from "bun:test";
import type { Result } from "@livespec/contracts";
import { validateBrief } from "../../src/domain/validate-brief.ts";
import { validateFindings } from "../../src/domain/validate-findings.ts";
import { validateOpen } from "../../src/domain/validate-open.ts";

const paths = (r: Result<unknown, { details: { issues: readonly { path: string }[] } }>) =>
  r.ok ? [] : r.error.details.issues.map((i) => i.path);

const change = (over: Record<string, unknown> = {}) => ({
  base: "rate-limit",
  intent: "limit",
  scope: "api",
  outOfScope: "ui",
  covers: [],
  ...over,
});
const ctx = { coverable: new Set([12]) };

describe("validateOpen", () => {
  const source = { kind: "issue", number: 12, version: "v1", title: "t" };
  test("a valid input", () => {
    const r = validateOpen({ projectId: "p1", title: "T", sources: [source], key: "k" });
    expect(r.ok && r.value.key).toBe("k");
  });
  test("invalid input lists every issue", () => {
    expect(paths(validateOpen({ projectId: "p1", title: "", sources: [] }))).toEqual([
      "title",
      "sources",
    ]);
  });
  test("source versions must be non-empty", () => {
    const r = validateOpen({ projectId: "p1", title: "T", sources: [{ ...source, version: " " }] });
    expect(paths(r)).toEqual(["sources.0.version"]);
  });
  test("content and tags are accepted", () => {
    const withExtras = {
      ...source,
      content: "Limit requests per IP",
      tags: ["backend", "security-review"],
    };
    const r = validateOpen({ projectId: "p1", title: "T", sources: [withExtras] });
    expect<unknown>(r.ok && r.value.sources[0]).toEqual(withExtras);
  });
  test("invalid content and tags list every issue", () => {
    const bad = { ...source, content: "x".repeat(20_001), tags: ["backend", "cooking", "backend"] };
    expect(paths(validateOpen({ projectId: "p1", title: "T", sources: [bad] }))).toEqual([
      "sources.0.content",
      "sources.0.tags.1",
      "sources.0.tags.2",
    ]);
  });
  test("empty content is refused", () => {
    const r = validateOpen({ projectId: "p1", title: "T", sources: [{ ...source, content: "" }] });
    expect(paths(r)).toEqual(["sources.0.content"]);
  });
  test("message and reference sources", () => {
    const r = validateOpen({
      projectId: "p1",
      title: "T",
      sources: [
        { kind: "message", messageId: "m-7", version: "1" },
        { kind: "reference", ref: "r", version: "1" },
      ],
    });
    expect(r.ok).toBe(true);
  });
});

describe("validateFindings", () => {
  const good = { claim: "c", status: "confirmed", evidence: [{ kind: "link", url: "u" }] };
  test("valid findings", () => {
    const r = validateFindings([
      good,
      { ...good, evidence: [{ kind: "command", command: "ls", output: "" }] },
    ]);
    expect(r.ok && r.value.length).toBe(2);
  });
  test("a finding without evidence is refused", () => {
    expect(paths(validateFindings([good, { ...good, evidence: [] }]))).toEqual([
      "findings.1.evidence",
    ]);
  });
  test("an empty list is refused", () => {
    expect(paths(validateFindings([]))).toEqual(["findings"]);
  });
});

describe("validateBrief", () => {
  const withChanges = (...changes: unknown[]) => validateBrief({ decisions: [], changes }, ctx);
  test("missing no-change reason", () => {
    expect(paths(validateBrief({ decisions: [] }, ctx))).toEqual(["noChangeReason"]);
  });
  test("a no-change brief with a reason", () => {
    expect(validateBrief({ decisions: [], noChangeReason: "done" }, ctx).ok).toBe(true);
  });
  test("cover outside the sources", () => {
    expect(paths(withChanges(change({ covers: [99] })))).toEqual(["changes.0.covers.0"]);
  });
  test("proposed dependency cycle", () => {
    const r = withChanges(
      change({ dependsOn: [{ proposed: 1 }] }),
      change({ base: "b", dependsOn: [{ proposed: 0 }] }),
    );
    expect(paths(r)).toContain("changes.0.dependsOn");
  });
  test("invalid base name", () => {
    expect(paths(withChanges(change({ base: "Add_Login" })))).toEqual(["changes.0.base"]);
    expect(paths(withChanges(change({ base: "a".repeat(42) })))).toEqual(["changes.0.base"]);
    expect(withChanges(change({ base: "a".repeat(41) })).ok).toBe(true);
  });
  test("duplicate bases", () => {
    expect(paths(withChanges(change(), change()))).toEqual(["changes.1.base"]);
  });
  test("empty amendment note", () => {
    const r = validateBrief({ amendments: [{ changeId: "c1", note: " ", covers: [] }] }, ctx);
    expect(paths(r)).toEqual(["amendments.0.note"]);
  });
  test("duplicate amendment of one change", () => {
    const a = { changeId: "c1", note: "n", covers: [] };
    expect(paths(validateBrief({ amendments: [a, a] }, ctx))).toEqual(["amendments.1.changeId"]);
  });
  test("priority defaults to normal", () => {
    const r = withChanges(change());
    expect(r.ok && r.value.changes[0]?.priority).toBe("normal");
  });
});
