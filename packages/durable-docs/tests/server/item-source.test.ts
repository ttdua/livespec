/* oxlint-disable unicorn/no-thenable -- Scenario.then is part of the contract */
import { afterEach, beforeEach, expect, test } from "bun:test";
import {
  idOf,
  type ChangeId,
  type DocId,
  type DomainEvent,
  type ProjectId,
} from "@livespec/contracts";
import {
  InMemoryEventBus,
  ManualClock,
  SequentialIdGenerator,
  noopTracer,
} from "@livespec/contracts/fakes";
import {
  createReferenceSearch,
  createReferencesProjector,
  referencesMigrations,
  type ReferencesTables,
} from "@livespec/references/server";
import { attachProjectors, type Projector } from "@livespec/store";
import { createTestStore, type TestStore } from "@livespec/store/testing";
import type { Kysely, KyselyPlugin } from "kysely";
import { requirementOfScenario } from "../../src/references/index.ts";
import { fixedSpecConcurrency } from "../../src/ports.ts";
import { docItemSource } from "../../src/server/item-source.ts";
import { scenarioReferenceId } from "../../src/server/scenario-id.ts";
import { createDurableDocs, type DeltaWrite } from "../../src/services/durable-docs.ts";
import { createDocsRepository } from "../../src/store/docs-repository.ts";
import { docsMigrations, type DocsDb } from "../../src/store/schema.ts";
import { content, must, unwrap } from "../services/harness.ts";
import { recordingLogger } from "../testing.ts";

type DB = DocsDb & ReferencesTables;
type Unscoped<W> = W extends unknown ? Omit<W, "projectId" | "changeId"> : never;
type Write = Unscoped<DeltaWrite>;
type AddedKind = Extract<Write, { op: "add" }>["kind"];

const P1 = idOf("project", "p1");
const P2 = idOf("project", "p2");
const START = new Date("2026-12-07T00:00:00Z");

let store: TestStore<DB>;

beforeEach(async () => {
  store = await createTestStore<DB>({ modules: [docsMigrations, referencesMigrations] });
});
afterEach(() => store.dispose());

function world(db: Kysely<DB> = store.db, order = (e: readonly DomainEvent[]) => e) {
  const references = createReferencesProjector<DB>([docItemSource], (x) => x);
  const reordered: Projector<DB, DomainEvent> = {
    name: references.name,
    project: (trx, events) => references.project(trx, order(events)),
  };
  attachProjectors(db, [reordered]);
  const clock = new ManualClock(START);
  const docs = createDurableDocs({
    repo: createDocsRepository(db, clock),
    concurrency: fixedSpecConcurrency("lock"),
    clock,
    ids: new SequentialIdGenerator(),
    logger: recordingLogger().logger,
    tracer: noopTracer,
    bus: new InMemoryEventBus(),
  });
  const search = createReferenceSearch({ db, tracer: noopTracer });
  let merges = 0;
  const nextChange = (): ChangeId => idOf("change", `change-${++merges}`);

  async function write(c: ChangeId, w: Write, p: ProjectId = P1): Promise<DocId> {
    return unwrap(await docs.writeDelta({ ...w, projectId: p, changeId: c })).itemId;
  }

  /** Writes `writes` as one change, merges it a second later and returns the item ids. */
  async function merge(writes: readonly Write[], p: ProjectId = P1): Promise<DocId[]> {
    const c = nextChange();
    const ids: DocId[] = [];
    for (const w of writes) ids.push(await write(c, w, p));
    clock.advance(1_000);
    unwrap(await docs.applyOnMerge(p, c));
    return ids;
  }

  return { docs, clock, search, nextChange, write, merge };
}

type World = ReturnType<typeof world>;

const scenario = (name: string, when = "a client exceeds") => ({
  name,
  when: [when],
  then: ["it is refused"],
});

const requirement = (
  capabilityId: DocId,
  scenarios = [scenario("rejects 101st request")],
  text = "The API SHALL cap requests.",
  name = "Per-IP cap",
) => ({ capabilityId, name, text, scenarios });

const add = (kind: AddedKind, body: unknown): Write => ({ op: "add", kind, content: body });
const edit = (itemId: DocId, body: unknown): Write => ({ op: "change", itemId, content: body });
const remove = (itemId: DocId): Write => ({ op: "remove", itemId });

/** Merges capability `rate-limit` and its requirement `Per-IP cap`. */
async function seed(w: World, p: ProjectId = P1) {
  const c = w.nextChange();
  const cap = await w.write(c, add("capability", content.capability()), p);
  const req = await w.write(c, add("requirement", requirement(cap)), p);
  w.clock.advance(1_000);
  unwrap(await w.docs.applyOnMerge(p, c));
  return { cap, req };
}

async function resolve(
  w: World,
  kind: "capability" | "requirement" | "scenario" | "document",
  id: string,
  version = 1,
  p: ProjectId = P1,
) {
  return w.search.resolve(p, { kind, id, version });
}

async function itemOf(...args: Parameters<typeof resolve>) {
  const found = await resolve(...args);
  if (found.status === "missing") throw new Error(`${args[1]} ${args[2]} is not indexed`);
  return found.item;
}

const scenarioTitles = async (w: World) =>
  (await w.search.search(P1, "sc:")).map((r) => r.title).toSorted();

test("Second version replaces the first", async () => {
  const w = world();
  const { cap, req } = await seed(w);
  await w.merge([edit(req, requirement(cap, undefined, "The API SHALL cap at 2."))]);
  expect(await resolve(w, "requirement", req)).toMatchObject({
    status: "changed",
    item: { version: 2, text: "The API SHALL cap at 2.", updatedAt: w.clock.now() },
  });
});

test("Removed item leaves the index", async () => {
  const w = world();
  const { cap, req } = await seed(w);
  await w.merge([remove(cap)]);
  for (const [kind, id] of [
    ["capability", cap],
    ["requirement", req],
    ["scenario", scenarioReferenceId(req, "rejects 101st request")],
  ] as const) {
    expect(await resolve(w, kind, id)).toMatchObject({ status: "missing" });
  }
});

test("Draft is not indexed", async () => {
  const w = world();
  const { cap } = await seed(w);
  await w.write(
    w.nextChange(),
    add("requirement", requirement(cap, undefined, undefined, "Burst")),
  );
  expect(await w.search.search(P1, "Burst")).toEqual([]);
});

test("Merged requirement is indexed", async () => {
  const w = world(store.db, (events) => events.toReversed());
  const { req } = await seed(w);
  expect(await resolve(w, "requirement", req)).toEqual({
    status: "current",
    referencedVersion: 1,
    item: {
      kind: "requirement",
      id: req,
      version: 1,
      title: "Per-IP cap",
      path: "rate-limit",
      text: "The API SHALL cap requests.",
      state: "living",
      open: true,
      updatedAt: w.clock.now(),
    },
  });
});

test("Merged capability is indexed", async () => {
  const w = world();
  const [cap] = await w.merge([
    add("capability", { ...content.capability(), paths: ["src/limits/**"] }),
  ]);
  expect(await itemOf(w, "capability", must(cap))).toMatchObject({
    title: "rate-limit",
    path: "",
  });
  expect((await w.search.search(P1, "src/limits")).map((r) => r.id)).toEqual([must(cap)]);
});

test("Documents are indexed by type", async () => {
  const w = world();
  const ids = await w.merge([
    add("product", content.text()),
    add("constraints", content.text("No cloud.")),
    add("decision", content.decision()),
    add("glossary-term", content.term()),
  ]);
  const expected = [
    ["product", "Product"],
    ["constraints", "Constraints"],
    ["decision", "1. Use SQLite"],
    ["term", "Unit"],
  ] as const;
  for (const [index, [type, title]] of expected.entries()) {
    expect(await itemOf(w, "document", `${type}:${must(ids[index])}`)).toMatchObject({
      title,
      path: type,
    });
  }
});

test("Superseded decision is closed", async () => {
  const w = world();
  const [first] = await w.merge([add("decision", content.decision())]);
  const c = w.nextChange();
  const second = await w.write(c, add("decision", content.decision("Use files")));
  await w.write(c, edit(must(first), content.decision("Use SQLite", "superseded", second)));
  unwrap(await w.docs.applyOnMerge(P1, c));
  expect(await itemOf(w, "document", `decision:${must(first)}`, 2)).toMatchObject({
    state: "superseded",
    open: false,
  });
  expect(await itemOf(w, "document", `decision:${second}`)).toMatchObject({
    state: "accepted",
    open: true,
  });
});

test("Scenario is indexed under its requirement", async () => {
  const w = world();
  await seed(w);
  const [found, ...rest] = await w.search.search(P1, "sc:");
  expect(rest).toEqual([]);
  expect(found).toMatchObject({
    title: "rejects 101st request",
    path: "rate-limit › Per-IP cap",
    version: 1,
  });
  const [requirementHit] = await w.search.search(P1, "req:");
  expect(requirementOfScenario(must(found).id)).toBe(must(requirementHit).id);
});

test("Renamed scenario leaves its old reference", async () => {
  const w = world();
  const { cap, req } = await seed(w);
  await w.merge([edit(req, requirement(cap, [scenario("refuses the 101st request")]))]);
  const old = scenarioReferenceId(req, "rejects 101st request");
  expect(await resolve(w, "scenario", old)).toMatchObject({ status: "missing" });
  expect(await scenarioTitles(w)).toEqual(["refuses the 101st request"]);
});

test("Requirements follow the new name", async () => {
  const w = world();
  const { cap, req } = await seed(w);
  await w.merge([edit(req, requirement(cap, undefined, "The API SHALL cap at 2."))]);
  const mergedAt = w.clock.now();
  await w.merge([edit(cap, content.capability("request-limits"))]);
  const sc = scenarioReferenceId(req, "rejects 101st request");
  expect(await resolve(w, "requirement", req, 2)).toMatchObject({
    status: "current",
    item: { path: "request-limits", updatedAt: mergedAt },
  });
  expect(await resolve(w, "scenario", sc, 2)).toMatchObject({
    status: "current",
    item: { path: "request-limits › Per-IP cap", updatedAt: mergedAt },
  });
});

test("Rename and edit in one merge", async () => {
  const w = world();
  const { cap, req } = await seed(w);
  await w.merge([edit(req, requirement(cap, undefined, "The API SHALL cap at 2."))]);
  await w.merge([
    edit(cap, content.capability("request-limits")),
    edit(req, requirement(cap, undefined, "The API SHALL cap at 3.")),
  ]);
  expect(await itemOf(w, "requirement", req, 3)).toMatchObject({
    version: 3,
    text: "The API SHALL cap at 3.",
    path: "request-limits",
  });
});

test("a requirement written before its capability's rename in one merge has the new path", async () => {
  const w = world();
  const { cap, req } = await seed(w);
  await w.merge([
    edit(req, requirement(cap, undefined, "The API SHALL cap at 2.")),
    edit(cap, content.capability("request-limits")),
  ]);
  expect(await itemOf(w, "requirement", req, 2)).toMatchObject({ path: "request-limits" });
});

test("another project's items are untouched", async () => {
  const w = world();
  const mine = await seed(w);
  const theirs = await seed(w, P2);
  const read = async () => [
    await resolve(w, "requirement", theirs.req, 1, P2),
    await w.search.search(P2, ""),
  ];
  const before = await read();
  await w.merge([
    edit(mine.cap, content.capability("request-limits")),
    edit(mine.req, requirement(mine.cap, undefined, "The API SHALL cap at 2.")),
  ]);
  expect(await read()).toEqual(before);
  const mineIds = (await w.search.search(P1, "")).map((r) => r.id);
  const theirIds = (await w.search.search(P2, "")).map((r) => r.id);
  expect(mineIds).toHaveLength(3);
  expect(theirIds).toHaveLength(3);
  expect(mineIds.filter((id) => theirIds.includes(id))).toEqual([]);
});

/** A world that keeps every statement it runs; `livingReads` picks the reads of the living docs. */
function recordingWorld() {
  const statements: string[] = [];
  const recorder: KyselyPlugin = {
    transformQuery: (a) => {
      statements.push(JSON.stringify(a.node));
      return a.node;
    },
    transformResult: async (a) => a.result,
  };
  const livingReads = () => statements.filter((s) => s.includes('"latest"'));
  return { w: world(store.db.withPlugin(recorder)), statements, livingReads };
}

test("adding capabilities reads no living docs", async () => {
  const { w, statements, livingReads } = recordingWorld();
  const totals: number[] = [];
  for (const count of [5, 10, 15]) {
    const c = w.nextChange();
    for (let i = 0; i < count; i += 1) {
      await w.write(c, add("capability", content.capability(`cap-${count}-${i}`)));
    }
    statements.length = 0;
    unwrap(await w.docs.applyOnMerge(P1, c));
    expect(livingReads()).toHaveLength(1);
    totals.push(statements.length);
  }
  const [five = 0, ten = 0, fifteen = 0] = totals;
  expect((ten - five) % 5).toBe(0);
  expect(fifteen - ten).toBe(ten - five);
});

test("a change that keeps the capability's name reads no living docs", async () => {
  const { w, statements, livingReads } = recordingWorld();
  const { cap } = await seed(w);
  const c = w.nextChange();
  await w.write(c, edit(cap, content.capability("rate-limit", "Caps every request.")));
  statements.length = 0;
  unwrap(await w.docs.applyOnMerge(P1, c));
  expect(livingReads()).toHaveLength(1);
});

test("a rename keeps the capability's other requirements at their version and update time", async () => {
  const w = world();
  const { cap, req } = await seed(w);
  const [other] = await w.merge([
    add("requirement", requirement(cap, undefined, undefined, "Burst")),
  ]);
  const read = async () => [
    await itemOf(w, "requirement", req),
    await itemOf(w, "requirement", must(other)),
  ];
  const before = await read();
  await w.merge([edit(cap, content.capability("request-limits"))]);
  expect(await read()).toEqual(before.map((item) => ({ ...item, path: "request-limits" })));
});
