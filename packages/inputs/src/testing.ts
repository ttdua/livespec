import type { Logger, LogFields, Span, SpanAttributes, Tracer } from "@livespec/contracts";
import {
  InMemoryEventBus,
  ManualClock,
  SequentialIdGenerator,
  noopLogger,
} from "@livespec/contracts/fakes";
import type { OutboxTables } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import type { Kysely } from "kysely";
import { createInputQueue } from "./server/input-queue.ts";
import {
  inputsMigrations,
  sqliteInputsRepositories,
  type InputsRepositories,
  type InputsTables,
} from "./store/index.ts";

export type RecordedSpan = { name: string; attributes: Record<string, string | number | boolean> };
export type RecordedLog = { level: string; msg: string; fields?: LogFields };

export function recordingTracer(): Tracer & { spans: RecordedSpan[]; errors: unknown[] } {
  const spans: RecordedSpan[] = [];
  const errors: unknown[] = [];
  return {
    spans,
    errors,
    span<T>(name: string, fn: (span: Span) => T, attributes?: SpanAttributes): T {
      const rec: RecordedSpan = { name, attributes: { ...attributes } };
      spans.push(rec);
      return fn({
        setAttribute: (k, v) => {
          rec.attributes[k] = v;
        },
        recordError: (e) => {
          errors.push(e);
        },
      });
    },
  };
}

export function recordingLogger(): Logger & { logs: RecordedLog[] } {
  const logs: RecordedLog[] = [];
  const at =
    (level: string) =>
    (msg: string, fields?: LogFields): void => {
      logs.push({ level, msg, ...(fields === undefined ? {} : { fields }) });
    };
  const logger: Logger & { logs: RecordedLog[] } = {
    ...noopLogger,
    logs,
    debug: at("debug"),
    info: at("info"),
    warn: at("warn"),
    error: at("error"),
    child: () => logger,
  };
  return logger;
}

/** A migrated store (unless `db` is given), fakes, recording collaborators and the queue. */
export async function setupInputs(
  opts: { repos?: InputsRepositories; db?: Kysely<OutboxTables & InputsTables> } = {},
) {
  const store =
    opts.db === undefined
      ? await createTestStore<OutboxTables & InputsTables>({ modules: [inputsMigrations] })
      : undefined;
  const db = (opts.db ?? store?.db) as Kysely<OutboxTables & InputsTables>;
  const repos = opts.repos ?? sqliteInputsRepositories;
  const clock = new ManualClock(new Date("2026-12-08T00:00:00Z"));
  const ids = new SequentialIdGenerator();
  const bus = new InMemoryEventBus();
  const logger = recordingLogger();
  const tracer = recordingTracer();
  const queue = createInputQueue({ db, repos, clock, ids, bus, logger, tracer });
  return { db, clock, ids, bus, logger, tracer, queue, dispose: () => store?.dispose() };
}
