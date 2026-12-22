import { idOf } from "@livespec/contracts";
import { describe, expect, test } from "bun:test";
import { contractOf, knownSpec, REQ_A, REQ_B } from "../testing/builders.ts";
import { canonicalContract, checkContracts } from "../../src/domain/contract.ts";

const check = (units: { name: string; contract: ReturnType<typeof contractOf> }[]) =>
  checkContracts(units, { known: knownSpec() });
const paths = (units: Parameters<typeof check>[0]) => check(units).map((i) => i.path);

describe("checkContracts", () => {
  test("a valid plan has no issue", () => {
    expect(
      check([
        { name: "form", contract: contractOf() },
        { name: "api", contract: contractOf({ depends: ["form"] }) },
      ]),
    ).toEqual([]);
  });

  test("Every invalid field is listed", () => {
    const issues = paths([
      { name: "Form", contract: contractOf() },
      { name: "two-lines", contract: contractOf({ verify: "bun test\nbun lint" }) },
      {
        name: "unknown-req",
        contract: contractOf({ covers: [idOf("doc", "nope")], scenarios: [] }),
      },
      { name: "a", contract: contractOf({ depends: ["b"] }) },
      { name: "b", contract: contractOf({ depends: ["a"] }) },
    ]);
    expect(issues).toContain("0.name");
    expect(issues).toContain("1.verify");
    expect(issues).toContain("2.covers.0");
    expect(issues).toContain("3.depends");
  });

  test("the cycle is reported once, at its first unit", () => {
    const issues = check([
      { name: "a", contract: contractOf({ depends: ["b"] }) },
      { name: "b", contract: contractOf({ depends: ["a"] }) },
    ]);
    expect(issues.filter((i) => i.path.endsWith("depends"))).toHaveLength(1);
    expect(issues[0]?.message).toContain("a → b → a");
  });

  test("a dense acyclic plan of 40 units validates quickly with no cycle issue", () => {
    const names = Array.from({ length: 40 }, (_, i) => `u${i}`);
    const units = names.map((name, i) => ({
      name,
      contract: contractOf({ depends: names.slice(0, i) }),
    }));
    const started = performance.now();
    expect(check(units)).toEqual([]);
    expect(performance.now() - started).toBeLessThan(1000);
  });

  test("two back edges over the same nodes are both reported", () => {
    const issues = check([
      { name: "a", contract: contractOf({ depends: ["b"] }) },
      { name: "b", contract: contractOf({ depends: ["a", "b"] }) },
    ]);
    expect(issues.map((i) => i.message)).toEqual([
      "dependency cycle a → b → a",
      "dependency cycle b → b",
    ]);
  });

  test("a self dependency is a cycle", () => {
    expect(paths([{ name: "a", contract: contractOf({ depends: ["a"] }) }])).toEqual(["0.depends"]);
  });

  test("a dependency on a missing unit is listed", () => {
    expect(paths([{ name: "a", contract: contractOf({ depends: ["ghost"] }) }])).toEqual([
      "0.depends.0",
    ]);
  });

  test("duplicate names are listed at the later unit", () => {
    expect(
      paths([
        { name: "a", contract: contractOf() },
        { name: "a", contract: contractOf() },
      ]),
    ).toEqual(["1.name"]);
  });

  test.each([
    ["41 characters", "a".repeat(41), false],
    ["42 characters", "a".repeat(42), true],
    ["double dash", "a--b", true],
    ["trailing dash", "a-", true],
    ["digits and dashes", "a1-b2", false],
  ])("name %s", (_label, name, invalid) => {
    expect(paths([{ name, contract: contractOf() }]).includes("0.name")).toBe(invalid);
  });

  test("a scenario of an uncovered requirement is listed", () => {
    const contract = contractOf({ scenarios: [{ requirementId: REQ_B, name: "empty" }] });
    expect(paths([{ name: "a", contract }])).toEqual(["0.scenarios.0"]);
  });

  test("a scenario unknown to its requirement is listed", () => {
    const contract = contractOf({ scenarios: [{ requirementId: REQ_A, name: "nope" }] });
    expect(paths([{ name: "a", contract }])).toEqual(["0.scenarios.0"]);
  });

  test.each([
    ["parent segment", ["src/../x.ts"]],
    ["leading ..", ["../x.ts"]],
    ["absolute", ["/etc/x"]],
    ["empty", [" "]],
  ])("file with %s is listed", (_label, files) => {
    expect(paths([{ name: "a", contract: contractOf({ files }) }])).toEqual(["0.files.0"]);
  });

  test("empty files and empty covers are listed", () => {
    const contract = contractOf({ files: [], covers: [], scenarios: [] });
    expect(paths([{ name: "a", contract }])).toEqual(["0.covers", "0.files"]);
  });

  test("an empty verify line is listed", () => {
    expect(paths([{ name: "a", contract: contractOf({ verify: "  " }) }])).toEqual(["0.verify"]);
  });
});

describe("canonicalContract", () => {
  test("is independent of key order", () => {
    const a = contractOf();
    const b = {
      verify: a.verify,
      depends: a.depends,
      files: a.files,
      scenarios: [{ name: "ok", requirementId: REQ_A }],
      covers: a.covers,
    };
    expect(canonicalContract(b)).toBe(canonicalContract(a));
  });

  test.each([
    ["verify", { verify: "other" }],
    ["files", { files: ["src/b.ts"] }],
    ["covers", { covers: [REQ_A, REQ_B] }],
  ])("changes with %s", (_field, patch) => {
    expect(canonicalContract(contractOf(patch))).not.toBe(canonicalContract(contractOf()));
  });
});
