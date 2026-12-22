import {
  idOf,
  isRecord,
  type DomainEvent,
  type LogFields,
  type Logger,
  type UsageRecord,
} from "@livespec/contracts";
import { InMemoryEventBus, ManualClock, SequentialIdGenerator } from "@livespec/contracts/fakes";
import { noopLogger, noopTracer } from "@livespec/contracts/system";
import { attachProjectors, transact, type OutboxTables, type Scheduler } from "@livespec/store";
import { createTestStore, type TestStore } from "@livespec/store/testing";
import type { ModelRates, PriceCatalog } from "../src/domain/prices.ts";
import { createRetentionSweep } from "../src/server/retention-sweep.ts";
import type { UsageDeps } from "../src/server/deps.ts";
import { createUsagePrices } from "../src/server/usage-prices.ts";
import { createUsageReports } from "../src/server/usage-reports.ts";
import { createUsageSettings } from "../src/server/usage-settings.ts";
import {
  createUsageFactsProjector,
  SqliteUsage,
  usageMigrations,
  type UsageTables,
} from "../src/store/index.ts";

export type StaticPriceEntry = {
  readonly provider: string;
  readonly modelId: string;
  readonly rates: ModelRates;
};

const sameRates = (a: ModelRates, b: ModelRates) =>
  a.input === b.input &&
  a.output === b.output &&
  a.cacheRead === b.cacheRead &&
  a.cacheWrite === b.cacheWrite &&
  JSON.stringify(a.tiers ?? []) === JSON.stringify(b.tiers ?? []);

/** In-memory catalog; a bare id matches only when all entries with it agree. */
export class StaticPriceCatalog implements PriceCatalog {
  constructor(private readonly entries: readonly StaticPriceEntry[]) {}

  rates(provider: string | undefined, modelId: string): ModelRates | undefined {
    const found = this.entries.filter(
      (e) => e.modelId === modelId && (provider === undefined || e.provider === provider),
    );
    const first = found[0];
    if (first === undefined) return undefined;
    return found.every((e) => sameRates(e.rates, first.rates)) ? first.rates : undefined;
  }
}

export function usageRecord(overrides: Partial<UsageRecord> = {}): UsageRecord {
  return {
    id: idOf("usage-record", "usage-1"),
    at: new Date("2026-12-01T00:00:00.000Z"),
    projectId: idOf("project", "proj-a"),
    role: "implementer",
    modelId: "anthropic/claude-x",
    tokens: { input: 10, output: 5, cacheRead: 0, cacheWrite: 0 },
    durationMs: 100,
    ...overrides,
  };
}

/** Scheduler driven by hand: `advance` fires every callback that has come due, synchronously. */
export class ManualScheduler implements Scheduler {
  #now = 0;
  #timers: { at: number; callback: () => void }[] = [];

  schedule(callback: () => void, delayMs: number): () => void {
    const timer = { at: this.#now + delayMs, callback };
    this.#timers.push(timer);
    return () => {
      this.#timers = this.#timers.filter((t) => t !== timer);
    };
  }

  advance(ms: number): void {
    this.#now += ms;
    const due = this.#timers.filter((t) => t.at <= this.#now);
    this.#timers = this.#timers.filter((t) => t.at > this.#now);
    for (const timer of due) timer.callback();
  }

  pending(): number {
    return this.#timers.length;
  }
}

export type RecordedEntry = { level: string; message: string; fields?: unknown };

export function recordingLogger(): Logger & { entries: RecordedEntry[] } {
  const entries: RecordedEntry[] = [];
  const at =
    (level: string) =>
    (message: string, fields?: LogFields): void => {
      entries.push({ level, message, ...(fields === undefined ? {} : { fields }) });
    };
  const logger: Logger & { entries: RecordedEntry[] } = {
    ...noopLogger,
    entries,
    debug: at("debug"),
    info: at("info"),
    warn: at("warn"),
    error: at("error"),
    child: () => logger,
  };
  return logger;
}

/** A migrated store with the facts projector attached, fakes and every usage service. */
export async function setupUsage(opts: { catalog?: PriceCatalog; start?: Date } = {}) {
  type Db = OutboxTables & UsageTables;
  const store: TestStore<Db> = await createTestStore<Db>({ modules: [usageMigrations] });
  const { db } = store;
  attachProjectors<Db, DomainEvent>(db, [createUsageFactsProjector()]);
  const clock = new ManualClock(opts.start ?? new Date("2026-12-08T00:00:00Z"));
  const bus = new InMemoryEventBus();
  const ids = new SequentialIdGenerator();
  const logger = recordingLogger();
  const scheduler = new ManualScheduler();
  const deps: UsageDeps = {
    db,
    catalog: opts.catalog ?? new StaticPriceCatalog([]),
    clock,
    bus,
    ids,
    logger,
    tracer: noopTracer,
  };
  const sweep = createRetentionSweep({ ...deps, scheduler });
  return {
    store,
    db,
    deps,
    clock,
    bus,
    ids,
    logger,
    scheduler,
    usage: new SqliteUsage(db),
    reports: createUsageReports(deps),
    prices: createUsagePrices(deps),
    settings: createUsageSettings(deps),
    sweep,
    emit: async (events: readonly DomainEvent[]): Promise<void> => {
      await transact(db, clock, async (uow) => {
        for (const e of events) uow.recordEvent(e);
      });
    },
    dispose: async () => {
      await sweep.stop();
      await store.dispose();
    },
  };
}

export type UsageTestbed = Awaited<ReturnType<typeof setupUsage>>;

/** Paths of the `issues` in a refusal's `details`; empty when the details carry none. */
export function issuePaths(details: unknown): string[] {
  if (!isRecord(details) || !Array.isArray(details.issues)) return [];
  return details.issues.flatMap((i: unknown) =>
    isRecord(i) && typeof i.path === "string" ? [i.path] : [],
  );
}
