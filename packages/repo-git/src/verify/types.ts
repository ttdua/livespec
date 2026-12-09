import type {
  Async,
  ChangeId,
  Clock,
  EventBus,
  IdGenerator,
  Logger,
  ProjectId,
  SessionId,
  Tracer,
  UnitId,
  VerifyOutcome,
  VerifyPort,
  VerifyRunId,
} from "@livespec/contracts";
import type { OutboxTables } from "@livespec/store";
import type { Kysely } from "kysely";
import type { ChangeRef, UnitRef } from "../workspace/refs.ts";
import type { RepoWorkspace } from "../workspace/repo-workspace.ts";
import type { DependencyLinker } from "./dependency-links.ts";
import type { SignalSink } from "./signal.ts";
import type { VerifyTables } from "./schema.ts";

export type VerifyTarget =
  | { readonly kind: "change"; readonly ref: ChangeRef }
  | { readonly kind: "unit"; readonly ref: UnitRef }
  | {
      readonly kind: "base";
      readonly ref: ChangeRef;
      readonly unit?: string;
      readonly base: string;
    };

export type VerifyRunRequest = {
  readonly projectId: ProjectId;
  readonly changeId: ChangeId;
  readonly sessionId?: SessionId;
  readonly target: VerifyTarget;
  readonly command: string;
  readonly timeoutMs: number;
  readonly secrets?: readonly string[];
};

export type CannotRunReason = Extract<VerifyOutcome, { kind: "cannot-run" }>["reason"];

export type VerifyRun = {
  readonly id: VerifyRunId;
  readonly projectId: ProjectId;
  readonly changeId: ChangeId;
  readonly unitId?: UnitId;
  readonly sessionId?: SessionId;
  readonly targetKind: VerifyTarget["kind"];
  readonly target: VerifyTarget;
  readonly baseSha?: string;
  /** Redacted. */
  readonly command: string;
  readonly timeoutMs: number;
  readonly state: "running" | "finished";
  readonly outcome?: VerifyOutcome["kind"];
  readonly exitCode?: number | null;
  readonly signal?: string | null;
  readonly reason?: CannotRunReason;
  readonly durationMs?: number;
  readonly outputTail: string;
  readonly startedAt: Date;
  readonly finishedAt?: Date;
};

export type VerifyRunnerErrorCode =
  | "invalid-request"
  | "busy"
  | "not-found"
  | "not-running"
  | "stopped";

export interface VerifyRunner {
  start(req: VerifyRunRequest): Async<VerifyRun, "invalid-request" | "busy" | "stopped">;
  wait(id: VerifyRunId): Async<VerifyRun, "not-found">;
  cancel(id: VerifyRunId): Async<void, "not-found" | "not-running">;
  get(id: VerifyRunId): Async<VerifyRun, "not-found">;
  list(q: { changeId: ChangeId }): Promise<readonly VerifyRun[]>;
  /** Closes runs left `running`; returns how many. */
  recover(): Promise<number>;
  /** Cancels in-flight runs and waits for them (bounded); afterwards `start` returns `stopped`. */
  stop(): Promise<void>;
}

export type VerifyRunnerDeps = {
  readonly db: Kysely<VerifyDb>;
  readonly workspace: Pick<RepoWorkspace, "resolveCommit" | "openVerifyBase" | "removeVerifyBase">;
  readonly verify: VerifyPort;
  readonly linker: DependencyLinker;
  readonly bus: EventBus;
  readonly clock: Clock;
  readonly ids: IdGenerator;
  readonly signals?: SignalSink;
  readonly knownSecrets: () => readonly string[];
  readonly logger: Logger;
  readonly tracer: Tracer;
  readonly outputIntervalMs?: number;
  /** Upper bound on how long `stop` waits for cancelled runs; default 10 000 ms. */
  readonly stopTimeoutMs?: number;
  readonly schedule?: (fn: () => void, ms: number) => () => void;
};

export type VerifyDb = OutboxTables & VerifyTables;
