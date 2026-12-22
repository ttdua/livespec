import type { LogFields, Logger, Span, SpanAttributes, Tracer } from "@livespec/contracts";
import { ManualClock, noopLogger } from "@livespec/contracts/fakes";
import { StaticSourceFetcher } from "@livespec/skills/fakes";
import { bunSkillCodec } from "@livespec/skills/server";
import { InMemoryHolderSource } from "../fakes/holder-source.ts";
import { InMemoryPackRepository } from "../fakes/repositories.ts";
import type { PacksServiceDeps } from "../../src/server/deps.ts";
import { createPacksService } from "../../src/server/packs-service.ts";

export type RecordedSpan = { name: string; attributes: Record<string, string | number | boolean> };
export type RecordedLog = { level: string; msg: string; fields?: LogFields };

export function recordingTracer(): Tracer & { spans: RecordedSpan[] } {
  const spans: RecordedSpan[] = [];
  return {
    spans,
    span<T>(name: string, fn: (span: Span) => T, attributes?: SpanAttributes): T {
      const rec: RecordedSpan = { name, attributes: { ...attributes } };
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

/** A service over in-memory fakes with recording collaborators. */
export function setupPacks(workflowPacks: Record<string, string> = {}) {
  const repo = new InMemoryPackRepository();
  const fetcher = new StaticSourceFetcher();
  const holders = new InMemoryHolderSource();
  const clock = new ManualClock(new Date("2026-12-11T00:00:00Z"));
  const logger = recordingLogger();
  const tracer = recordingTracer();
  const deps: PacksServiceDeps = {
    repo,
    fetcher,
    codec: bunSkillCodec,
    projects: { workflowPackOf: async (id) => workflowPacks[id] },
    holderSources: [holders],
    clock,
    logger,
    tracer,
  };
  return { service: createPacksService(deps), deps, repo, fetcher, holders, clock, logger, tracer };
}
