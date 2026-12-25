import { describe } from "bun:test";
import { sql } from "kysely";
import {
  idOf,
  type ChangeId,
  type DocId,
  type DomainEvent,
  type ProjectId,
  type Tracer,
} from "@livespec/contracts";
import {
  InMemoryEventBus,
  ManualClock,
  SequentialIdGenerator,
  noopTracer,
} from "@livespec/contracts/fakes";
import { attachProjectors } from "@livespec/store";
import type { Kysely } from "kysely";
import { createTestStore } from "@livespec/store/testing";
import type { DocKind, SpecConcurrency } from "../../src/domain/records.ts";
import type { DocsRepository, SpecConcurrencySource } from "../../src/ports.ts";
import { createDocsRepository } from "../../src/store/docs-repository.ts";
import { InMemoryDocsRepository } from "../store/in-memory-repository.ts";
import { docsMigrations, type DocsDb } from "../../src/store/schema.ts";
import { recordingLogger, type LogRecord } from "../testing.ts";
import {
  createDurableDocs,
  type DeltaWrite,
  type DurableDocs,
} from "../../src/services/durable-docs.ts";

export const P: ProjectId = idOf("project", "p1");
export const SEED: ChangeId = idOf("change", "seed");
export const change = (name: string): ChangeId => idOf("change", name);
export const START = new Date("2026-12-07T00:00:00Z");

type Backend = {
  repo: DocsRepository;
  failVersionInsertFor(itemId: DocId): Promise<void>;
  recorded(): readonly DomainEvent[];
} & AsyncDisposable;

type SeedItem = { kind: DocKind; content: unknown };

export type Harness = {
  readonly docs: DurableDocs;
  readonly clock: ManualClock;
  readonly logs: LogRecord[];
  /** Names of the spans opened so far, in order. */
  readonly spans: string[];
  /** Domain events published on the bus, in order. */
  readonly events: DomainEvent[];
  readonly bus: InMemoryEventBus;
  /** Events the repository recorded for projectors, in order. */
  recorded(): readonly DomainEvent[];
  setMode(mode: SpecConcurrency): void;
  failVersionInsertFor(itemId: DocId): Promise<void>;
  /** Writes `w` and returns its item id; throws on a refusal. */
  write(w: DeltaWrite): Promise<DocId>;
  /** Applies a change's delta on merge; throws on a refusal. */
  apply(c: ChangeId, p?: ProjectId): Promise<void>;
  /** Adds the items as change `seed`, applies it and returns their ids in order. */
  seed(items: readonly SeedItem[], p?: ProjectId): Promise<DocId[]>;
} & AsyncDisposable;

/** A value that must exist (a destructured seed id, a lookup); throws otherwise. */
export function must<T>(value: T | undefined | null): T {
  if (value === undefined || value === null) throw new Error("expected a value, got none");
  return value;
}

/** Value of a successful result; throws on a refusal. */
export const unwrap = <T>(r: { ok: true; value: T } | { ok: false; error: unknown }): T => {
  if (!r.ok) throw new Error(`unexpected refusal: ${JSON.stringify(r.error)}`);
  return r.value;
};

async function inMemory(): Promise<Backend> {
  const repo = new InMemoryDocsRepository();
  return {
    repo,
    failVersionInsertFor: async (id) => repo.failVersionInsertFor(id),
    recorded: () => repo.recorded,
    [Symbol.asyncDispose]: async () => {},
  };
}

/** Attaches a projector to `db` and returns the list of events it has received. */
export function recordingProjector(db: Kysely<DocsDb>): readonly DomainEvent[] {
  const received: DomainEvent[] = [];
  attachProjectors<DocsDb, DomainEvent>(db, [
    {
      name: "recording",
      project: async (_trx, events) => {
        received.push(...events);
      },
    },
  ]);
  return received;
}

async function sqlite(): Promise<Backend> {
  const store = await createTestStore<DocsDb>({ modules: [docsMigrations] });
  const received = recordingProjector(store.db);
  return {
    repo: createDocsRepository(store.db, { now: () => new Date(0) }),
    failVersionInsertFor: async (itemId) => {
      await sql`
        create trigger docs_test_fail before insert on docs_versions
        when NEW.item_id = ${sql.lit(itemId)}
        begin select raise(abort, 'injected'); end
      `.execute(store.db);
    },
    recorded: () => received,
    [Symbol.asyncDispose]: () => store.dispose(),
  };
}

function mutableConcurrency(): SpecConcurrencySource & { set(mode: SpecConcurrency): void } {
  let current: SpecConcurrency = "lock";
  return {
    mode: async () => current,
    set: (mode) => {
      current = mode;
    },
  };
}

async function build(backend: Backend): Promise<Harness> {
  const clock = new ManualClock(START);
  const concurrency = mutableConcurrency();
  const { logger, records } = recordingLogger();
  const bus = new InMemoryEventBus();
  const spans: string[] = [];
  const tracer: Tracer = {
    span: (name, fn, attributes) => {
      spans.push(name);
      return noopTracer.span(name, fn, attributes);
    },
  };
  const events: DomainEvent[] = [];
  bus.subscribe("*", (e) => {
    events.push(e);
  });
  const docs = createDurableDocs({
    repo: backend.repo,
    concurrency,
    clock,
    ids: new SequentialIdGenerator(),
    logger,
    tracer,
    bus,
  });
  const write = async (w: DeltaWrite) => unwrap(await docs.writeDelta(w)).itemId;
  return {
    docs,
    clock,
    logs: records,
    spans,
    events,
    bus,
    setMode: (mode) => concurrency.set(mode),
    failVersionInsertFor: (itemId) => backend.failVersionInsertFor(itemId),
    recorded: () => backend.recorded(),
    write,
    apply: async (c, p = P) => {
      unwrap(await docs.applyOnMerge(p, c));
    },
    seed: async (items, p = P) => {
      const ids: DocId[] = [];
      for (const i of items) {
        ids.push(await write({ projectId: p, changeId: SEED, op: "add", ...i }));
      }
      unwrap(await docs.applyOnMerge(p, SEED));
      records.length = 0;
      events.length = 0;
      return ids;
    },
    [Symbol.asyncDispose]: () => backend[Symbol.asyncDispose](),
  };
}

/** Runs `suite` once per repository: in-memory and SQLite. */
export function forEachRepository(suite: (setup: () => Promise<Harness>) => void): void {
  for (const [name, make] of [
    ["in-memory", inMemory],
    ["SQLite", sqlite],
  ] as const) {
    describe(name, () => suite(async () => build(await make())));
  }
}

// oxlint-disable-next-line unicorn/no-thenable -- Scenario.then is part of the contract
const scenario = { name: "Over cap", when: ["a client exceeds"], then: ["it is refused"] };

/** Valid write contents per kind. */
export const content = {
  capability: (name = "rate-limit", purpose = "Caps requests.") => ({ name, purpose, paths: [] }),
  requirement: (
    capabilityId: DocId,
    name = "Per-IP cap",
    text = "The API SHALL cap requests.",
  ) => ({
    capabilityId,
    name,
    text,
    scenarios: [scenario],
  }),
  text: (text = "A product.") => ({ text }),
  term: (term = "Unit", definition = "A piece of work.") => ({ term, definition }),
  decision: (
    title = "Use SQLite",
    status: "accepted" | "superseded" = "accepted",
    supersededBy: DocId | null = null,
  ) => ({
    title,
    body: "Because.",
    status,
    supersededBy,
  }),
};
