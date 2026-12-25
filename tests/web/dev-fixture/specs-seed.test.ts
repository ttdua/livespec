import { describe, expect, test } from "bun:test";
import { idOf, type ChangeId } from "@livespec/contracts";
import {
  InMemoryEventBus,
  ManualClock,
  SequentialIdGenerator,
  noopLogger,
  noopTracer,
} from "@livespec/contracts/fakes";
import { extractChips } from "@livespec/references";
import * as v from "valibot";
import { createDurableDocs } from "@livespec/durable-docs";
import { InMemoryDocsRepository, fixedSpecConcurrency } from "@livespec/durable-docs/testing";
import {
  addCapabilities,
  seedSpecs,
  repoArgs,
  writeSpecDelta,
  type SpecsSeedDeps,
} from "../../../apps/web/src/lib/features/dev-fixture/server/specs-seed.ts";

const P = idOf("project", "p1");

/** Real durable docs; a changes stub that keys creation like `ChangesService.create`. */
function setup() {
  const docs = createDurableDocs({
    repo: new InMemoryDocsRepository(),
    concurrency: fixedSpecConcurrency("lock"),
    clock: new ManualClock(new Date("2026-12-07T00:00:00Z")),
    ids: new SequentialIdGenerator(),
    logger: noopLogger,
    tracer: noopTracer,
    bus: new InMemoryEventBus(),
  });
  const byKey = new Map<string, { id: ChangeId; name: string }>();
  const inputs: unknown[] = [];
  const deps: SpecsSeedDeps = {
    docs,
    changes: {
      create: async (input) => {
        inputs.push(input);
        const { projectId, key, base } = input as { projectId: string; key: string; base: string };
        const slot = `${projectId}/${key}`;
        let found = byKey.get(slot);
        if (found === undefined) {
          found = { id: idOf("change", `c${byKey.size + 1}`), name: base };
          byKey.set(slot, found);
        }
        return { ok: true, value: { id: found.id } };
      },
    },
  };
  const names = () => [...byKey.values()].map((c) => c.name);
  return { deps, docs, names, inputs };
}

async function snapshot(s: ReturnType<typeof setup>, p = P) {
  const living = await s.docs.living(p);
  const versions = await s.docs.histories(
    p,
    living.map((i) => i.id),
  );
  return {
    living,
    versions: versions.length,
    locks: await s.docs.locks(p),
    open: await s.docs.openDeltas(p),
    names: s.names(),
  };
}

describe("seedSpecs", () => {
  test("seeds the living docs, a second version and an open change", async () => {
    const s = setup();
    await seedSpecs(s.deps, P);
    const living = await s.docs.living(P);
    const named = (kind: string) =>
      living.filter((i) => i.kind === kind).map((i) => i.content as Record<string, unknown>);
    expect(named("capability")).toMatchObject([{ name: "rate-limit", purpose: "Caps requests." }]);
    expect(named("requirement").map((r) => r["name"])).toEqual(["Per-IP cap", "Burst"]);
    expect(named("product")).toHaveLength(1);
    expect(named("constraints")).toHaveLength(1);
    expect(
      named("glossary-term")
        .map((t) => t["term"])
        .toSorted((a, b) => String(a).localeCompare(String(b))),
    ).toEqual(["Cap", "Unit"]);
    const decisions = living.filter((i) => i.kind === "decision");
    const second = decisions.find((d) => d.content.number === 2);
    expect(decisions.find((d) => d.content.number === 1)?.content).toMatchObject({
      title: "Use SQLite",
      status: "superseded",
      supersededBy: second?.id,
    });
    expect(second?.content).toMatchObject({ title: "Use files", status: "accepted" });
    expect(
      living.find((i) => i.kind === "requirement" && i.content.name === "Per-IP cap")?.version,
    ).toBe(2);
    expect(s.names()).toEqual(["seed-docs", "supersede-sqlite", "tighten-limits", "add-cache"]);
    expect((await s.docs.locks(P)).length).toBeGreaterThan(0);
    const open = await s.docs.openDeltas(P);
    expect(open).toHaveLength(1);
    expect(open[0]?.ops).toMatchObject([{ op: "change", kind: "requirement" }]);
  });

  test("a second call changes nothing", async () => {
    const s = setup();
    await seedSpecs(s.deps, P);
    const first = await snapshot(s);
    await seedSpecs(s.deps, P);
    expect(await snapshot(s)).toEqual(first);
  });

  test("creates each change with its name as base and key", async () => {
    const s = setup();
    await seedSpecs(s.deps, P);
    expect(s.inputs).toHaveLength(4);
    for (const input of s.inputs) {
      expect(input).toMatchObject({ priority: "normal", dependsOn: [] });
      const { base, key } = input as { base: string; key: string };
      expect(key).toBe(base);
    }
  });

  test("another project is seeded separately", async () => {
    const s = setup();
    const other = idOf("project", "p2");
    await seedSpecs(s.deps, P);
    await seedSpecs(s.deps, other);
    expect((await s.docs.living(other)).length).toBe((await s.docs.living(P)).length);
    expect(s.names()).toHaveLength(8);
  });
});

describe("addCapabilities", () => {
  test("adds the capabilities with their requirements, once", async () => {
    const s = setup();
    const ids = await addCapabilities(s.deps, P, { count: 3, requirements: 2 });
    expect(ids).toHaveLength(3);
    const living = await s.docs.living(P);
    expect(living.filter((i) => i.kind === "capability")).toHaveLength(3);
    expect(living.filter((i) => i.kind === "requirement")).toHaveLength(6);
    await addCapabilities(s.deps, P, { count: 3, requirements: 2 });
    expect(await s.docs.living(P)).toEqual(living);
    expect(s.names()).toEqual(["bulk-3-2"]);
  });
});

describe("writeSpecDelta", () => {
  test("a requirement change stays open, an applied term lands", async () => {
    const s = setup();
    await seedSpecs(s.deps, P);
    await writeSpecDelta(s.deps, P, {
      change: "live-1",
      op: "change-requirement",
      target: "Burst",
      apply: false,
    });
    expect((await s.docs.openDeltas(P)).length).toBe(2);
    await writeSpecDelta(s.deps, P, {
      change: "live-2",
      op: "add-term",
      target: "Quota",
      apply: true,
    });
    const terms = (await s.docs.living(P)).flatMap((i) =>
      i.kind === "glossary-term" ? [i.content.term] : [],
    );
    expect(terms).toContain("Quota");
  });
});

describe("writeSpecDelta apply", () => {
  test("an applied requirement change lands with a text naming its change", async () => {
    const s = setup();
    await seedSpecs(s.deps, P);
    await writeSpecDelta(s.deps, P, {
      change: "live-3",
      op: "change-requirement",
      target: "Burst",
      apply: true,
    });
    const burst = (await s.docs.living(P)).find(
      (i) => i.kind === "requirement" && i.content.name === "Burst",
    );
    expect(burst?.kind === "requirement" && burst.content.text).toContain("Changed by live-3.");
  });
});

describe("repoArgs", () => {
  test("accepts no argument, a repo name, and refuses a bad one", () => {
    expect(v.safeParse(repoArgs, undefined).success).toBe(true);
    expect(v.safeParse(repoArgs, { repo: "other" }).success).toBe(true);
    expect(v.safeParse(repoArgs, { repo: "Bad Name" }).success).toBe(false);
  });
});

describe("seedSpecs chips", () => {
  test("Requirement text shows chips: the seeded text holds a requirement, a change and an issue chip", async () => {
    const s = setup();
    await seedSpecs(s.deps, P);
    const burst = (await s.docs.living(P)).find(
      (i) => i.kind === "requirement" && i.content.name === "Burst",
    );
    const text = burst?.kind === "requirement" ? burst.content.text : "";
    expect(extractChips(text).map((c) => c.reference.kind)).toEqual([
      "requirement",
      "change",
      "issue",
    ]);
  });
});

describe("seedSpecs requirements", () => {
  test("adds the named requirements once, next to the seeded ones", async () => {
    const s = setup();
    await seedSpecs(s.deps, P, ["Retry-After"]);
    await seedSpecs(s.deps, P, ["Retry-After"]);
    const names = (await s.docs.living(P)).flatMap((i) =>
      i.kind === "requirement" ? [i.content.name] : [],
    );
    expect(names.toSorted()).toEqual(["Burst", "Per-IP cap", "Retry-After"]);
  });
});

test("a requirement given with a text keeps it", async () => {
  const s = setup();
  await seedSpecs(s.deps, P, [{ name: "Linked work", text: "It SHALL follow ref:issue/1@1." }]);
  const found = (await s.docs.living(P)).find(
    (i) => i.kind === "requirement" && i.content.name === "Linked work",
  );
  expect(found?.content).toMatchObject({ text: "It SHALL follow ref:issue/1@1." });
});
