import { describe, expect, test } from "bun:test";
import { domainError } from "@livespec/contracts";
import { lenientObjectPath } from "../../src/domain/parameter-rules.ts";
import { CALLER, setup } from "./main-agent-setup.ts";

const requirement = {
  capabilityId: "d-1",
  name: "Rate limit",
  text: "The API SHALL limit requests.",
  // oxlint-disable-next-line unicorn/no-thenable -- Scenario.then is part of the contract
  scenarios: [{ name: "Too many", when: ["a burst"], then: ["429"] }],
};

const ADD_CAPABILITY = {
  op: "add",
  kind: "capability",
  content: { name: "rate-limit", purpose: "Limit requests", paths: [] },
};
const CHANGE_REQUIREMENT = {
  op: "change",
  item: "requirement:d-2",
  kind: "requirement",
  content: requirement,
};
const ADD_TERM = {
  op: "add",
  kind: "glossary-term",
  content: { term: "burst", definition: "many requests at once" },
};

const issuePaths = (r: { outcome: string; issues?: readonly { path: string }[] }) =>
  r.issues?.map((i) => i.path);

describe("Change document tool", () => {
  test("only the given fields reach the port", async () => {
    const s = setup();
    const r = await s.call("write_change_document", { design: "Token bucket" });
    expect(r).toEqual({
      outcome: "ok",
      data: { reference: "ref:document/change-document%3Ac1@1" },
    });
    expect(s.ports.calls.documents).toEqual([{ by: CALLER, fields: { design: "Token bucket" } }]);
  });

  test("Call without a field", async () => {
    const s = setup();
    for (const args of [{}, { problem: "  " }, { scope: "" }]) {
      expect(await s.call("write_change_document", args)).toMatchObject({
        outcome: "failed",
        code: "invalid-document",
      });
    }
    expect(s.ports.calls.documents).toEqual([]);
  });

  test("a field over 20 000 characters is invalid", async () => {
    const s = setup();
    for (const field of ["problem", "scope", "outOfScope", "design"]) {
      const r = await s.call("write_change_document", { [field]: "x".repeat(20_001) });
      expect(r.outcome).toBe("invalid");
    }
    expect(s.ports.calls.documents).toEqual([]);
  });
});

describe("Spec delta tool", () => {
  test("Mixed operations", async () => {
    const s = setup();
    s.ports.refuseOperation(1, domainError("spec-locked", "locked by change c2"));
    const operations = [ADD_CAPABILITY, CHANGE_REQUIREMENT, ADD_TERM];
    expect(await s.call("edit_spec_delta", { operations })).toEqual({
      outcome: "ok",
      data: {
        applied: [
          { index: 0, item: "d-1" },
          { index: 2, item: "d-3" },
        ],
        refused: [{ index: 1, code: "spec-locked", message: "locked by change c2" }],
        reference: "ref:document/spec-delta%3Ac1@1",
      },
    });
    expect<unknown>(s.ports.calls.deltas).toEqual([{ by: CALLER, ops: operations }]);
  });

  test("every kind of content reaches the port", async () => {
    const s = setup();
    const operations = [
      { op: "add", kind: "requirement", content: requirement },
      { op: "add", kind: "product", content: { text: "A product" } },
      { op: "change", item: "d-4", kind: "constraints", content: { text: "Bun only" } },
      {
        op: "add",
        kind: "decision",
        content: { title: "Bucket", body: "b", status: "superseded", supersededBy: "decision:d-5" },
      },
      { op: "remove", item: "term:d-7" },
    ];
    expect(await s.call("edit_spec_delta", { operations })).toMatchObject({ outcome: "ok" });
    expect<unknown>(s.ports.calls.deltas[0]?.ops).toEqual(operations);
  });

  test("Unknown content key", async () => {
    const s = setup();
    const content = { ...requirement, priority: "high" };
    const r = await s.call("edit_spec_delta", {
      operations: [{ op: "add", kind: "requirement", content }],
    });
    expect(r.outcome).toBe("invalid");
    if (r.outcome === "invalid") expect(issuePaths(r)).toContain("operations.0.content.priority");
    expect(s.ports.calls.deltas).toEqual([]);
  });

  test("content over 50 000 characters as JSON is invalid", async () => {
    const s = setup();
    const overhead = JSON.stringify({ text: "" }).length;
    const sized = (length: number) => ({
      op: "add",
      kind: "product",
      content: { text: "x".repeat(length - overhead) },
    });
    const r = await s.call("edit_spec_delta", { operations: [ADD_TERM, sized(50_001)] });
    expect(r.outcome).toBe("invalid");
    if (r.outcome === "invalid") expect(issuePaths(r)).toEqual(["operations.1.content"]);
    expect(s.ports.calls.deltas).toEqual([]);
    expect((await s.call("edit_spec_delta", { operations: [sized(50_000)] })).outcome).toBe("ok");
  });

  test("0 and 51 operations are invalid", async () => {
    const s = setup();
    for (const length of [0, 51]) {
      const operations = Array.from({ length }, () => ({ op: "remove", item: "d-1" }));
      expect((await s.call("edit_spec_delta", { operations })).outcome).toBe("invalid");
    }
    expect(s.ports.calls.deltas).toEqual([]);
  });

  test("an operation of another shape applies nothing", async () => {
    const s = setup();
    for (const bad of [
      { op: "add", kind: "scenario", content: {} },
      { op: "change", kind: "product", content: { text: "x" } },
      { op: "remove", item: "d-1", kind: "product" },
    ]) {
      const r = await s.call("edit_spec_delta", { operations: [ADD_TERM, bad] });
      expect(r.outcome).toBe("invalid");
    }
    expect(s.ports.calls.deltas).toEqual([]);
  });

  test("the registered schema has no lenient object", () => {
    const listed = setup().registry.list("main");
    const schema = listed.find((t) => t.name === "edit_spec_delta")?.inputSchema;
    expect(schema).toBeDefined();
    expect(lenientObjectPath(schema ?? {})).toBeUndefined();
    expect(JSON.stringify(schema)).toContain("scenarios");
  });
});
