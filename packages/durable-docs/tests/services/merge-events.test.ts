import { describe, expect, test } from "bun:test";
import type { DomainEvent } from "@livespec/contracts";
import {
  InMemoryEventBus,
  ManualClock,
  SequentialIdGenerator,
  noopTracer,
} from "@livespec/contracts/fakes";
import { attachProjectors } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import { fixedSpecConcurrency } from "../../src/ports.ts";
import { createDurableDocs } from "../../src/services/durable-docs.ts";
import { createDocsRepository } from "../../src/store/docs-repository.ts";
import { docsMigrations, type DocsDb } from "../../src/store/schema.ts";
import { recordingLogger } from "../testing.ts";
import { P, START, change, content, forEachRepository, must, unwrap } from "./harness.ts";

const A = change("a");
const B = change("b");

forEachRepository((setup) => {
  test("Version events reach projectors before commit", async () => {
    await using h = await setup();
    for (const term of ["One", "Two"]) {
      await h.write({
        projectId: P,
        changeId: A,
        op: "add",
        kind: "glossary-term",
        content: content.term(term),
      });
    }
    expect(await h.docs.locks(P)).not.toEqual([]);

    const result = unwrap(await h.docs.applyOnMerge(P, A));

    expect(result.events).toHaveLength(2);
    expect(h.recorded()).toEqual(result.events);
    expect(h.recorded().map((e) => e.type)).not.toContain("doc.locks-changed");
  });

  test("a refused apply records nothing", async () => {
    await using h = await setup();
    h.setMode("detect");
    const [term] = await h.seed([{ kind: "glossary-term", content: content.term() }]);
    for (const c of [A, B]) {
      await h.write({
        projectId: P,
        changeId: c,
        op: "change",
        itemId: must(term),
        content: content.term("Unit", `by ${c}`),
      });
    }
    await h.apply(A);
    const before = [...h.recorded()];

    const r = await h.docs.applyOnMerge(P, B);

    expect(r.ok).toBe(false);
    expect(h.recorded()).toEqual(before);
  });
});

describe("SQLite projector", () => {
  test("Failing projector rolls the merge back", async () => {
    const store = await createTestStore<DocsDb>({ modules: [docsMigrations] });
    try {
      const clock = new ManualClock(START);
      const bus = new InMemoryEventBus();
      const published: DomainEvent[] = [];
      bus.subscribe("*", (e) => {
        published.push(e);
      });
      const docs = createDurableDocs({
        repo: createDocsRepository(store.db, clock),
        concurrency: fixedSpecConcurrency("lock"),
        clock,
        ids: new SequentialIdGenerator(),
        logger: recordingLogger().logger,
        tracer: noopTracer,
        bus,
      });
      unwrap(
        await docs.writeDelta({
          projectId: P,
          changeId: A,
          op: "add",
          kind: "glossary-term",
          content: content.term(),
        }),
      );
      attachProjectors<DocsDb, DomainEvent>(store.db, [
        {
          name: "failing",
          project: async () => {
            throw new Error("projector failed");
          },
        },
      ]);
      const delta = await docs.delta(A);
      const locks = await docs.locks(P);
      published.length = 0;

      await expect(docs.applyOnMerge(P, A)).rejects.toThrow("projector failed");

      expect(await docs.living(P)).toEqual([]);
      expect(await docs.delta(A)).toEqual(delta);
      expect(await docs.locks(P)).toEqual(locks);
      expect(published).toEqual([]);
    } finally {
      await store.dispose();
    }
  });
});
