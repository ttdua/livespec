import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { contractOf, knownSpec, planOf, REQ_A, unitOf, verifyRun } from "../testing/builders.ts";
import { buildIssues, coverage, planIssues, type PlanIssueFacts } from "../../src/domain/checks.ts";
import type { BaseRunFact, SpecFacts } from "../../src/domain/facts.ts";
import type { UnitStatusView } from "../../src/domain/unit.ts";

const delta = (scenarios: string[] = ["ok", "expired"]): SpecFacts => ({
  hasDelta: true,
  known: knownSpec(),
  delta: [{ requirementId: REQ_A, name: "Login", capabilityId: idOf("doc", "cap-1"), scenarios }],
  capabilities: 1,
});
const limits = { fixRounds: 5, maxUnits: 8, maxCapabilities: 3 };
const form = unitOf("form");
const run = (patch: Partial<BaseRunFact> = {}): BaseRunFact => ({
  unit: "form",
  baseSha: "base1",
  command: form.contract.verify,
  state: "finished",
  result: verifyRun("red"),
  ...patch,
});
const issues = (checks: string[], patch: Partial<PlanIssueFacts> = {}) =>
  planIssues({
    checks,
    units: [form],
    spec: delta(["ok"]),
    limits,
    baseRuns: [run()],
    gateApproved: false,
    plan: planOf(),
    ...patch,
  });
const codes = (r: readonly { code: string }[]) => r.map((i) => i.code);

describe("coverage", () => {
  test("Coverage gap names the requirement and scenario", () => {
    const r = issues(["coverage"], { spec: delta() });
    expect(codes(r)).toEqual(["coverage-gap"]);
    expect(r[0]?.message).toContain("expired");
    expect(r[0]?.message).toContain("Login");
  });
  test("a change without a delta has no gap; dropped units do not cover", () => {
    const none: SpecFacts = { hasDelta: false, known: knownSpec(), delta: [], capabilities: 0 };
    expect(coverage(none, [form]).gaps).toEqual([]);
    expect(coverage(delta(["ok"]), [{ ...form, dropped: true }]).gaps).toHaveLength(1);
    expect(coverage(delta(["ok"]), [form]).rows[0]?.unitIds).toEqual([form.id]);
  });
  test("Only named checks run", () => {
    expect(issues(["units-format"], { spec: delta() })).toEqual([]);
  });
});

describe("units-format and classification", () => {
  test("no units", () => {
    expect(codes(issues(["units-format"], { units: [] }))).toEqual(["no-units"]);
  });
  test("invalid stored contract carries the unit id", () => {
    const bad = unitOf("form", { contract: contractOf({ verify: "" }) });
    const r = issues(["units-format"], { units: [bad] });
    expect(r[0]).toMatchObject({ code: "invalid-unit", subject: bad.id });
  });
  test("missing inferred tag is unclassified", () => {
    const u = unitOf("form", { contract: contractOf({ files: ["web/a.svelte"] }) });
    expect(codes(issues(["unit-classification"], { units: [u] }))).toEqual(["unclassified"]);
    expect(issues(["unit-classification"])).toEqual([]);
  });
});

describe("verify-red-on-base", () => {
  const check = (baseRuns: BaseRunFact[]) => codes(issues(["verify-red-on-base"], { baseRuns }));
  test("Green on base fails, subject is the unit id", () => {
    const r = issues(["verify-red-on-base"], { baseRuns: [run({ result: verifyRun("green") })] });
    expect(r[0]).toMatchObject({ code: "green-on-base", subject: form.id });
  });
  test("Missing tool is not red", () => {
    expect(check([run({ result: verifyRun("cannot-run", { reason: "not-found" }) })])).toEqual([
      "base-run-cannot-run",
    ]);
  });
  test("Red on base passes", () => expect(check([run()])).toEqual([]));
  test("running is pending", () => {
    expect(check([run({ state: "running" })])).toEqual(["base-run-pending"]);
  });
  test("old command or old base is missing", () => {
    expect(check([run({ command: "old" })])).toEqual(["base-run-missing"]);
    expect(check([run({ baseSha: "old" })])).toEqual(["base-run-missing"]);
    expect(check([])).toEqual(["base-run-missing"]);
  });
  test("the latest matching run wins; dropped units are skipped", () => {
    expect(check([run({ result: verifyRun("green") }), run()])).toEqual([]);
    expect(
      codes(issues(["verify-red-on-base"], { units: [{ ...form, dropped: true }], baseRuns: [] })),
    ).toEqual([]);
  });
});

describe("size-limits", () => {
  const nine = Array.from({ length: 9 }, (_, i) => unitOf(`u${i}`));
  test("Nine units with a delta", () => {
    expect(codes(issues(["size-limits"], { units: nine }))).toEqual(["too-many-units"]);
  });
  test("Fix without a spec change has no size limit", () => {
    const spec: SpecFacts = { hasDelta: false, known: knownSpec(), delta: [], capabilities: 9 };
    expect(issues(["size-limits"], { units: nine, spec })).toEqual([]);
  });
  test("Approved gate waives the limit", () => {
    expect(issues(["size-limits"], { units: nine, gateApproved: true })).toEqual([]);
  });
  test("too-many-capabilities with 4 capabilities; dropped units not counted", () => {
    expect(codes(issues(["size-limits"], { spec: { ...delta(), capabilities: 4 } }))).toEqual([
      "too-many-capabilities",
    ]);
    expect(issues(["size-limits"], { units: nine.map((u) => ({ ...u, dropped: true })) })).toEqual(
      [],
    );
  });
});

describe("buildIssues", () => {
  const a = unitOf("a");
  const b = unitOf("b");
  const status = (s: UnitStatusView["status"]): UnitStatusView => ({
    status: s,
    reasons: [],
    round: 0,
    budget: 5,
  });
  test("Build exit waits for every unit", () => {
    const r = buildIssues(
      [a, b],
      new Map([
        [a.id, status("done")],
        [b.id, status("running")],
      ]),
      new Map([[a.id, "yes" as const]]),
    );
    expect(r).toMatchObject([{ code: "unit-not-done", subject: b.id }]);
  });
  test("Rewritten change branch is caught; a failure names itself", () => {
    const r = buildIssues(
      [a, b],
      new Map([
        [a.id, status("done")],
        [b.id, status("done")],
      ]),
      new Map<typeof a.id, "yes" | "no" | { failed: string }>([
        [a.id, "no"],
        [b.id, { failed: "git broke" }],
      ]),
    );
    expect(codes(r)).toEqual(["unit-not-merged", "unit-not-merged"]);
    expect(r[1]?.message).toContain("git broke");
  });
  test("dropped units are ignored", () => {
    expect(buildIssues([{ ...a, dropped: true }], new Map(), new Map())).toEqual([]);
  });
});
