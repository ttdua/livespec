// oxlint-disable unicorn/no-thenable -- Scenario.then is part of the contract
import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { pathOf } from "../../src/domain/paths.ts";
import type { DocItem } from "../../src/domain/records.ts";
import { slugify } from "../../src/domain/slug.ts";
import { validate, type ValidationCode, type ValidationIssue } from "../../src/domain/validate.ts";
import { capability, decision, requirement, term } from "../testing/builders.ts";

const id = (n: string) => idOf("doc", n);

function product(text = "Product."): DocItem {
  return { id: id("product"), kind: "product", version: 1, content: { text } };
}

function codesOf(issues: readonly ValidationIssue[]): ValidationCode[] {
  return issues.map((i) => i.code);
}

function one(docs: DocItem[], code: ValidationCode): ValidationIssue {
  const found = validate(docs).filter((i) => i.code === code);
  expect(found).toHaveLength(1);
  const [issue] = found;
  if (issue === undefined) throw new Error(`no ${code} issue`);
  return issue;
}

describe("validate: requirements", () => {
  test("requirement without a scenario fails", () => {
    const cap = capability({ id: id("cap") });
    const req = requirement({
      id: id("req"),
      capabilityId: cap.id,
      name: "Per-IP cap",
      text: "The API SHALL cap requests.",
      scenarios: [],
    });
    const issue = one([cap, req], "no-scenario");
    expect(issue.path).toBe("specs/rate-limit/spec.md");
    expect(issue.itemId).toBe(req.id);
    expect(issue.message.toLowerCase()).toContain("scenario");
  });

  test("requirement text without SHALL or MUST fails", () => {
    const cap = capability({ id: id("cap") });
    const req = requirement({
      id: id("req"),
      capabilityId: cap.id,
      text: "The API caps requests.",
    });
    const issue = one([cap, req], "missing-normative-word");
    expect(issue.itemId).toBe(req.id);
    expect(issue.path).toBe("specs/rate-limit/spec.md");
  });

  test.each([
    ["The API shall cap requests.", false],
    ["The API SHALLOW cap requests.", false],
    ["The API MUST cap requests.", true],
    ["MUST.", true],
    ["The API SHALL cap requests.", true],
  ])("normative word rule for %p passes=%p", (text, passes) => {
    const cap = capability({ id: id("cap") });
    const req = requirement({ id: id("req"), capabilityId: cap.id, text });
    const codes = codesOf(validate([cap, req]));
    expect(codes.includes("missing-normative-word")).toBe(!passes);
  });

  test("scenario without a WHEN line fails", () => {
    const cap = capability({ id: id("cap") });
    const req = requirement({
      id: id("req"),
      capabilityId: cap.id,
      scenarios: [{ name: "Over cap", when: [], then: ["it is refused"] }],
    });
    const issue = one([cap, req], "scenario-missing-when");
    expect(issue.itemId).toBe(req.id);
  });

  test("each broken scenario is reported once", () => {
    const cap = capability({ id: id("cap") });
    const req = requirement({
      id: id("req"),
      capabilityId: cap.id,
      scenarios: [
        { name: "A", when: [], then: ["ok"] },
        { name: "B", when: ["x"], then: [] },
        { name: "C", when: [], then: [] },
      ],
    });
    const issues = validate([cap, req]);
    expect(codesOf(issues).filter((c) => c === "scenario-missing-when")).toHaveLength(2);
    expect(codesOf(issues).filter((c) => c === "scenario-missing-then")).toHaveLength(2);
    expect(issues.every((i) => i.itemId === req.id)).toBe(true);
  });

  test("scenario without a THEN line fails", () => {
    const cap = capability({ id: id("cap") });
    const req = requirement({
      id: id("req"),
      capabilityId: cap.id,
      scenarios: [{ name: "Over cap", when: ["a client exceeds"], then: [] }],
    });
    const issue = one([cap, req], "scenario-missing-then");
    expect(issue.itemId).toBe(req.id);
  });

  test("duplicate requirement names report the second item and name the capability", () => {
    const cap = capability({ id: id("cap") });
    const first = requirement({ id: id("r1"), capabilityId: cap.id, name: "Per-IP cap" });
    const second = requirement({ id: id("r2"), capabilityId: cap.id, name: "Per-IP cap" });
    const issue = one([cap, first, second], "duplicate-requirement");
    expect(issue.itemId).toBe(second.id);
    expect(issue.message).toContain("rate-limit");
  });

  test("orphan requirement fails at its capabilityId path", () => {
    const req = requirement({ id: id("req"), capabilityId: id("missing") });
    const issue = one([req], "orphan-requirement");
    expect(issue.itemId).toBe(req.id);
    expect(issue.path).toBe("specs/missing/spec.md");
  });
});

describe("validate: names and references", () => {
  test("empty glossary definition fails", () => {
    const t = term({ id: id("unit"), term: "Unit", definition: "" });
    const issue = one([t], "empty-definition");
    expect(issue.itemId).toBe(t.id);
    expect(issue.path).toBe("specs/glossary.md");
  });

  test("terms equal ignoring case are duplicates", () => {
    const a = term({ id: id("t1"), term: "Cap" });
    const b = term({ id: id("t2"), term: "cap" });
    const issue = one([a, b], "duplicate-term");
    expect(issue.itemId).toBe(b.id);
  });

  test("superseded decision without successor fails", () => {
    const d2 = decision({ id: id("d2"), number: 2, status: "superseded", supersededBy: null });
    const issue = one([d2], "missing-successor");
    expect(issue.itemId).toBe(d2.id);
    expect(issue.path).toBe("specs/decisions/0002-use-sqlite.md");
  });

  test("superseded decision with unknown successor fails", () => {
    const d2 = decision({
      id: id("d2"),
      number: 2,
      status: "superseded",
      supersededBy: id("ghost"),
    });
    const issue = one([d2], "missing-successor");
    expect(issue.itemId).toBe(d2.id);
  });

  test("superseded decision by an existing decision passes", () => {
    const d2 = decision({ id: id("d2"), number: 2, status: "superseded", supersededBy: id("d3") });
    const d3 = decision({ id: id("d3"), number: 3, title: "Use Postgres" });
    expect(codesOf(validate([d2, d3]))).not.toContain("missing-successor");
  });

  test("two product items fail as duplicate singleton", () => {
    const a = product("One.");
    const b: DocItem = { ...product("Two."), id: id("product-2") };
    const issue = one([a, b], "duplicate-singleton");
    expect(issue.itemId).toBe(b.id);
    expect(issue.path).toBe("specs/product.md");
  });

  test("two capabilities with one name fail and name the capability", () => {
    const a = capability({ id: id("c1"), name: "rate-limit" });
    const b = capability({ id: id("c2"), name: "rate-limit" });
    const issue = one([a, b], "duplicate-capability");
    expect(issue.itemId).toBe(b.id);
    expect(issue.message).toContain("rate-limit");
  });

  test("two decisions with one number fail", () => {
    const a = decision({ id: id("d1"), number: 2 });
    const b = decision({ id: id("d2"), number: 2, title: "Other" });
    const issue = one([a, b], "duplicate-decision-number");
    expect(issue.itemId).toBe(b.id);
  });

  test.each([
    ["capability", capability({ id: id("c"), name: "   " })],
    ["requirement", requirement({ id: id("r"), capabilityId: id("c"), name: "  " })],
    ["glossary term", term({ id: id("t"), term: "\t" })],
    ["decision title", decision({ id: id("d"), title: " " })],
  ])("empty %s name fails", (_label, item) => {
    const docs: DocItem[] = [item];
    if (item.kind === "requirement") docs.unshift(capability({ id: id("c") }));
    expect(codesOf(validate(docs))).toContain("empty-name");
  });
});

describe("validate: output", () => {
  test("valid docs give an empty list", () => {
    const cap = capability({ id: id("cap") });
    const req = requirement({ id: id("req"), capabilityId: cap.id });
    const t = term({ id: id("term") });
    const d = decision({ id: id("d1") });
    expect(validate([cap, req, t, d, product()])).toEqual([]);
  });

  test("issues are sorted by path, then code, then item id", () => {
    const cap = capability({ id: id("cap") });
    // Two requirements of one capability share a path, so code and item id break ties.
    const reqB = requirement({
      id: id("r-b"),
      capabilityId: cap.id,
      name: "B",
      text: "No keyword.",
      scenarios: [],
    });
    const reqA = requirement({
      id: id("r-a"),
      capabilityId: cap.id,
      name: "A",
      text: "No keyword.",
      scenarios: [],
    });
    const badTerm = term({ id: id("a-term"), definition: "" });
    const issues = validate([cap, reqB, reqA, badTerm]);
    const order = issues.map((i) => [i.path, i.code, i.itemId]);
    expect(order).toEqual([
      ["specs/glossary.md", "empty-definition", id("a-term")],
      ["specs/rate-limit/spec.md", "missing-normative-word", id("r-a")],
      ["specs/rate-limit/spec.md", "missing-normative-word", id("r-b")],
      ["specs/rate-limit/spec.md", "no-scenario", id("r-a")],
      ["specs/rate-limit/spec.md", "no-scenario", id("r-b")],
    ]);
    expect(new Set(issues.map((i) => i.severity))).toEqual(new Set(["error"]));
  });
});

describe("pathOf", () => {
  test("decision path uses zero-padded number and slug", () => {
    const d = decision({ id: id("d"), number: 7, title: "Ünïcode — ✓" });
    expect(pathOf(d, [d])).toBe("specs/decisions/0007-n-code.md");
  });

  test("product, constraints and glossary paths", () => {
    const p = product();
    const c: DocItem = { id: id("c"), kind: "constraints", version: 1, content: { text: "x" } };
    const t = term({ id: id("t") });
    expect(pathOf(p, [p])).toBe("specs/product.md");
    expect(pathOf(c, [c])).toBe("specs/constraints.md");
    expect(pathOf(t, [t])).toBe("specs/glossary.md");
  });
});

describe("slugify", () => {
  test.each([
    ["Use SQLite", "use-sqlite"],
    ["  Keep  it -- simple!  ", "keep-it-simple"],
    ["Ünïcode — ✓", "n-code"],
    ["✓✓", "decision"],
    ["", "decision"],
  ])("slugify(%p) is %p", (title, expected) => {
    expect(slugify(title)).toBe(expected);
  });
});
