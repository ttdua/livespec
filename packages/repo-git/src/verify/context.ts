import {
  redactAndTail,
  type DomainEvent,
  type EventOf,
  type EventType,
  type ProjectId,
  type VerifyRunId,
} from "@livespec/contracts";
import { createRunRepository, type RunRepository } from "./run-repository.ts";
import type { VerifyRun, VerifyRunnerDeps } from "./types.ts";

export const DEFAULT_OUTPUT_INTERVAL_MS = 1000;
export const DEFAULT_STOP_TIMEOUT_MS = 10_000;

/** Shared state of one runner: its dependencies, repository and in-flight runs. */
export type RunnerContext = {
  readonly deps: VerifyRunnerDeps;
  readonly repo: RunRepository;
  readonly inflight: Map<VerifyRunId, InflightRun>;
  /** Runs whose result is stored but whose cleanup still runs; `wait` joins them. */
  readonly settling: Map<VerifyRunId, Promise<VerifyRun>>;
  /** Starts past the stopped check that have not yet registered their run; `stop` joins them. */
  readonly starting: Set<Promise<unknown>>;
  /** Set by `stop`; new starts are refused. */
  stopped: boolean;
};

export type InflightRun = {
  readonly controller: AbortController;
  readonly busyKey: string;
  done: Promise<VerifyRun>;
};

export const createContext = (deps: VerifyRunnerDeps): RunnerContext => ({
  deps,
  repo: createRunRepository(deps.db),
  inflight: new Map(),
  settling: new Map(),
  starting: new Set(),
  stopped: false,
});

export function secretsOf(ctx: RunnerContext, extra: readonly string[] | undefined): string[] {
  return [...ctx.deps.knownSecrets(), ...(extra ?? [])];
}

/** Redacts without a size limit, for command lines. */
export const redactAll = (text: string, secrets: readonly string[]): string =>
  redactAndTail(text, secrets, Number.POSITIVE_INFINITY);

export function verifyEvent<T extends "verify.started" | "verify.finished" | "verify.output">(
  ctx: RunnerContext,
  type: T,
  projectId: ProjectId,
  payload: EventOf<T>["payload"],
): DomainEvent {
  return {
    id: ctx.deps.ids.next("event"),
    type,
    occurredAt: ctx.deps.clock.now(),
    projectId,
    payload,
  } as DomainEvent & { type: EventType };
}
