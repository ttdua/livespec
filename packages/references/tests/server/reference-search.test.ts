import { expect, test } from "bun:test";
import {
  idOf,
  type DomainEvent,
  type Span,
  type SpanAttributes,
  type Tracer,
} from "@livespec/contracts";
import { ManualClock } from "@livespec/contracts/fakes";
import { attachProjectors, transact, type UnitOfWork } from "@livespec/store";
import { formatChip } from "../../src/domain/chips.ts";
import { fakeItemSource } from "../testing/fake-source.ts";
import { createReferenceSearch } from "../../src/server/reference-search.ts";
import { createReferencesProjector } from "../../src/server/projector.ts";
import { item, newDb, p1, seed, type TestDb } from "./test-support.ts";

type Recorded = { name: string; attributes: SpanAttributes };

function recordingTracer(): Tracer & { spans: Recorded[] } {
  const spans: Recorded[] = [];
  return {
    spans,
    span<T>(name: string, fn: (span: Span) => T, attributes?: SpanAttributes): T {
      const rec = { name, attributes: { ...attributes } };
      spans.push(rec);
      return fn({
        setAttribute: (k, v) => {
          rec.attributes[k] = v;
        },
        recordError: () => {},
      });
    },
  };
}

type ChangeEventType = "change.created" | "change.abandoned";

function event(type: ChangeEventType): DomainEvent {
  const base = { id: idOf("event", `e-${type}`), occurredAt: new Date(0), projectId: p1 };
  const changeId = idOf("change", "c1");
  return type === "change.created"
    ? { ...base, type, payload: { changeId, name: "n" } }
    : { ...base, type, payload: { changeId } };
}

const clock = new ManualClock(new Date(0));
const run = (db: Awaited<ReturnType<typeof newDb>>, type: ChangeEventType) =>
  transact(db, clock, async (uow: UnitOfWork<TestDb, DomainEvent>) => {
    uow.recordEvent(event(type));
  });

test("search after commit finds the projected item; removed item is gone", async () => {
  const db = await newDb();
  attachProjectors(db, [
    createReferencesProjector(
      [
        fakeItemSource("fake", {
          "change.created": () => [{ op: "upsert", item: item("Per-IP cap", { id: "c1" }) }],
          "change.abandoned": () => [{ op: "remove", kind: "change", id: "c1" }],
        }),
      ],
      (index) => index,
    ),
  ]);
  const svc = createReferenceSearch({ db, tracer: recordingTracer() });
  await run(db, "change.created");
  expect((await svc.search(p1, "per-ip")).map((r) => r.id)).toEqual(["c1"]);
  await run(db, "change.abandoned");
  expect(await svc.search(p1, "per-ip")).toEqual([]);
  expect((await svc.resolve(p1, { kind: "change", id: "c1", version: 1 })).status).toBe("missing");
});

test("Search span", async () => {
  const db = await newDb();
  const tracer = recordingTracer();
  await createReferenceSearch({ db, tracer }).search(p1, "req:cap");
  expect(tracer.spans).toEqual([
    {
      name: "references.search",
      attributes: { "project.id": "p1", "reference.kind": "requirement" },
    },
  ]);
});

test("Search span without kind has no reference.kind", async () => {
  const db = await newDb();
  const tracer = recordingTracer();
  await createReferenceSearch({ db, tracer }).search(p1, "cap");
  expect(tracer.spans[0]?.attributes).toEqual({ "project.id": "p1" });
});

test("Resolve spans", async () => {
  const db = await newDb();
  await seed(db, p1, item("C", { id: "c1" }));
  const tracer = recordingTracer();
  const svc = createReferenceSearch({ db, tracer });
  const ref = { kind: "change", id: "c1", version: 1 } as const;
  await svc.resolve(p1, ref);
  const text = `${formatChip("a", ref)} ${formatChip("b", ref)}`;
  expect(await svc.resolveText(p1, text)).toHaveLength(2);
  expect(tracer.spans).toEqual([
    { name: "references.resolve", attributes: { "project.id": "p1", "reference.kind": "change" } },
    { name: "references.resolve", attributes: { "project.id": "p1" } },
  ]);
});

test("resolveMany span counts references", async () => {
  const db = await newDb();
  await seed(db, p1, item("C", { id: "c1" }));
  const tracer = recordingTracer();
  const ref = { kind: "change", id: "c1", version: 1 } as const;
  await createReferenceSearch({ db, tracer }).resolveMany(p1, [ref, ref, ref]);
  expect(tracer.spans).toEqual([
    { name: "references.resolve-many", attributes: { "project.id": "p1", "reference.count": 3 } },
  ]);
});

test("resolveTexts span counts chips and records no resolve span", async () => {
  const db = await newDb();
  await seed(db, p1, item("C", { id: "c1" }));
  const tracer = recordingTracer();
  const ref = { kind: "change", id: "c1", version: 1 } as const;
  const text = `${formatChip("a", ref)} ${formatChip("b", ref)}`;
  await createReferenceSearch({ db, tracer }).resolveTexts(p1, [text]);
  expect(tracer.spans).toEqual([
    { name: "references.resolve-many", attributes: { "project.id": "p1", "reference.count": 2 } },
  ]);
});

test("resolveText equals resolveTexts for one text and records one resolve span", async () => {
  const db = await newDb();
  await seed(db, p1, item("C", { id: "c1" }));
  const tracer = recordingTracer();
  const svc = createReferenceSearch({ db, tracer });
  const ref = { kind: "change", id: "c1", version: 2 } as const;
  const text = `${formatChip("a", ref)} ${formatChip("b", ref)}`;
  const single = await svc.resolveText(p1, text);
  const batch = await svc.resolveTexts(p1, [text]);
  expect(batch).toEqual([single]);
  expect(tracer.spans.filter((s) => s.name === "references.resolve")).toHaveLength(1);
  expect(tracer.spans.filter((s) => s.name === "references.resolve-many")).toHaveLength(1);
});

async function seededService(count: number) {
  const db = await newDb();
  await seed(db, p1, ...Array.from({ length: count }, (_, i) => item(`cache ${i}`)));
  return createReferenceSearch({ db, tracer: recordingTracer() });
}

test("limit 0 is clamped to one result", async () => {
  const svc = await seededService(5);
  expect(await svc.search(p1, "cache", { limit: 0 })).toHaveLength(1);
});

test("limit 99 is clamped to fifty results", async () => {
  const svc = await seededService(60);
  expect(await svc.search(p1, "cache", { limit: 99 })).toHaveLength(50);
});

test("default limit is twenty results", async () => {
  const svc = await seededService(25);
  expect(await svc.search(p1, "cache")).toHaveLength(20);
});

test.each(["!!!", "--"])("punctuation-only query %s matches nothing", async (q) => {
  const svc = await seededService(3);
  expect(await svc.search(p1, q)).toEqual([]);
});

test("empty term after a kind prefix still lists the kind", async () => {
  const svc = await seededService(3);
  expect(await svc.search(p1, "chg:")).toHaveLength(3);
});

test("short term needs a word prefix, not a substring", async () => {
  const db = await newDb();
  await seed(db, p1, item("Per-IP cap", { kind: "unit" }));
  const svc = createReferenceSearch({ db, tracer: recordingTracer() });
  expect(await svc.search(p1, "u:ap")).toEqual([]);
  expect(await svc.search(p1, "u:ca")).toHaveLength(1);
});
