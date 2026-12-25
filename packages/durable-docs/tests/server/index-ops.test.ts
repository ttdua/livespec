/* oxlint-disable unicorn/no-thenable -- Scenario.then is part of the contract */
import { expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import type { IndexOp } from "@livespec/references/server";
import type { Scenario, VersionByKind } from "../../src/domain/records.ts";
import { docIndexOps } from "../../src/server/index-ops.ts";
import { scenarioReferenceId } from "../../src/server/scenario-id.ts";

const AT = new Date("2026-12-07T00:00:00Z");
const CAP = idOf("doc", "c1");
const REQ = idOf("doc", "r1");
const ITEM = idOf("doc", "i1");

const meta = { version: 2, removed: false, changeId: idOf("change", "a"), createdAt: AT };
const common = { version: 2, state: "living", open: true, updatedAt: AT };

const scenario = (name: string, when = "a client exceeds"): Scenario => ({
  name,
  when: [when, "again"],
  then: ["it is refused"],
});

const requirement = (
  scenarios: readonly Scenario[],
  removed = false,
): VersionByKind["requirement"] => ({
  ...meta,
  removed,
  itemId: REQ,
  kind: "requirement",
  content: {
    capabilityId: CAP,
    name: "Per-IP cap",
    text: "The API SHALL cap.",
    position: 0,
    scenarios,
  },
});

const indexRequirement = (
  scenarios: readonly Scenario[],
  previous?: VersionByKind["requirement"],
) => docIndexOps({ version: requirement(scenarios), previous, capabilityName: "rate-limit" });

const requirementItem: IndexOp = {
  op: "upsert",
  item: {
    ...common,
    kind: "requirement",
    id: REQ,
    title: "Per-IP cap",
    path: "rate-limit",
    text: "The API SHALL cap.",
  },
};

const scenarioItem = (name: string, when = "a client exceeds"): IndexOp => ({
  op: "upsert",
  item: {
    ...common,
    kind: "scenario",
    id: scenarioReferenceId(REQ, name),
    title: name,
    path: "rate-limit › Per-IP cap",
    text: `${when}\nagain\nit is refused`,
  },
});

const removeScenario = (name: string): IndexOp => ({
  op: "remove",
  kind: "scenario",
  id: scenarioReferenceId(REQ, name),
});

const capability: VersionByKind["capability"] = {
  ...meta,
  itemId: CAP,
  kind: "capability",
  content: { name: "rate-limit", purpose: "Caps requests.", paths: ["src/limits/**", "a.ts"] },
};

const product: VersionByKind["product"] = {
  ...meta,
  itemId: ITEM,
  kind: "product",
  content: { text: "A product." },
};
const constraints: VersionByKind["constraints"] = {
  ...meta,
  itemId: ITEM,
  kind: "constraints",
  content: { text: "No cloud." },
};
const term: VersionByKind["glossary-term"] = {
  ...meta,
  itemId: ITEM,
  kind: "glossary-term",
  content: { term: "Unit", definition: "A piece of work." },
};
const decision = (status: "accepted" | "superseded"): VersionByKind["decision"] => ({
  ...meta,
  itemId: ITEM,
  kind: "decision",
  content: {
    number: 1,
    title: "Use SQLite",
    body: "Because.",
    status,
    supersededBy: status === "superseded" ? idOf("doc", "i2") : null,
  },
});

test("a capability is indexed with its purpose and owned paths", () => {
  expect(docIndexOps({ version: capability, previous: undefined })).toEqual([
    {
      op: "upsert",
      item: {
        ...common,
        kind: "capability",
        id: CAP,
        title: "rate-limit",
        path: "",
        text: "Caps requests.\nsrc/limits/**\na.ts",
      },
    },
  ]);
});

test("a requirement is indexed with its scenarios", () => {
  expect(indexRequirement([scenario("a")])).toEqual([requirementItem, scenarioItem("a")]);
});

test.each([
  { version: product, type: "product", title: "Product", text: "A product." },
  { version: constraints, type: "constraints", title: "Constraints", text: "No cloud." },
  { version: term, type: "term", title: "Unit", text: "A piece of work." },
  { version: decision("accepted"), type: "decision", title: "1. Use SQLite", text: "Because." },
])("a $type is indexed as a document", ({ version, type, title, text }) => {
  const state = version.kind === "decision" ? "accepted" : "living";
  expect(docIndexOps({ version, previous: undefined })).toEqual([
    {
      op: "upsert",
      item: { ...common, kind: "document", id: `${type}:i1`, title, path: type, text, state },
    },
  ]);
});

test("a superseded decision is closed", () => {
  expect(docIndexOps({ version: decision("superseded"), previous: undefined })).toEqual([
    {
      op: "upsert",
      item: {
        ...common,
        kind: "document",
        id: "decision:i1",
        title: "1. Use SQLite",
        path: "decision",
        text: "Because.",
        state: "superseded",
        open: false,
      },
    },
  ]);
});

test.each([
  { version: capability, kind: "capability", id: "c1" },
  { version: product, kind: "document", id: "product:i1" },
  { version: constraints, kind: "document", id: "constraints:i1" },
  { version: term, kind: "document", id: "term:i1" },
  { version: decision("accepted"), kind: "document", id: "decision:i1" },
] as const)("a removed $id leaves the index", ({ version, kind, id }) => {
  expect(docIndexOps({ version: { ...version, removed: true }, previous: version })).toEqual([
    { op: "remove", kind, id },
  ]);
});

test("a removed requirement takes each distinct scenario with it", () => {
  const scenarios = [scenario("a"), scenario("a", "other"), scenario("b"), scenario(" ")];
  expect(
    docIndexOps({ version: requirement(scenarios, true), previous: requirement(scenarios) }),
  ).toEqual([
    { op: "remove", kind: "requirement", id: REQ },
    removeScenario("a"),
    removeScenario("b"),
  ]);
});

test("Scenarios with the same name", () => {
  expect(indexRequirement([scenario("Over cap", "first"), scenario("Over cap", "second")])).toEqual(
    [requirementItem, scenarioItem("Over cap", "first")],
  );
});

test("Blank scenario name", () => {
  expect(indexRequirement([scenario(""), scenario("  "), scenario("Over cap")])).toEqual([
    requirementItem,
    scenarioItem("Over cap"),
  ]);
});

test("Long scenario name", () => {
  const name = "too long ".repeat(56).slice(0, 500);
  const [, op] = indexRequirement([scenario(name)]);
  const id = op?.op === "upsert" ? op.item.id : "";
  expect(name).toHaveLength(500);
  expect(id).toStartWith("r1:");
  expect(id.length).toBeLessThanOrEqual(200);
  expect(id).not.toMatch(/\s/);
});

test("a scenario id is the requirement id and the digest of the name", () => {
  expect(scenarioReferenceId(REQ, "Trần cap")).toBe(
    `r1:${new Bun.CryptoHasher("sha256").update("Trần cap").digest("hex").slice(0, 16)}`,
  );
});

test("a new version removes only the scenarios it no longer has", () => {
  const previous = requirement([scenario("a"), scenario("b")]);
  expect(indexRequirement([scenario("b"), scenario("c")], previous)).toEqual([
    requirementItem,
    scenarioItem("b"),
    scenarioItem("c"),
    removeScenario("a"),
  ]);
});

test("a living requirement without its capability name is refused", () => {
  expect(() => docIndexOps({ version: requirement([]), previous: undefined })).toThrow("r1");
});
