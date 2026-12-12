import {
  idOf,
  isOneOf,
  type ChangeId,
  type ProjectId,
  type VerifyRunId,
} from "@livespec/contracts";
import type { Kysely } from "kysely";
import * as v from "valibot";
import type { VerifyRunRow } from "./schema.ts";
import type { CannotRunReason, VerifyDb, VerifyRun, VerifyTarget } from "./types.ts";

export type RunResult = {
  readonly outcome: "green" | "red" | "cannot-run";
  readonly exitCode?: number | null;
  readonly signal?: string | null;
  readonly reason?: CannotRunReason;
  readonly durationMs: number;
  readonly outputTail: string;
  readonly finishedAt: Date;
};

export interface RunRepository {
  insert(run: VerifyRun): Promise<void>;
  /** Marks a `running` run finished; returns false when it was not running. */
  finish(id: VerifyRunId, result: RunResult): Promise<boolean>;
  get(id: VerifyRunId): Promise<VerifyRun | undefined>;
  listByChange(changeId: ChangeId): Promise<readonly VerifyRun[]>;
  /** Newest `green` or `red` base run with the key; `cannot-run` is never a memo. */
  findMemo(
    projectId: ProjectId,
    changeId: ChangeId,
    unitId: string | undefined,
    baseSha: string,
    command: string,
  ): Promise<VerifyRun | undefined>;
  listRunning(): Promise<readonly VerifyRun[]>;
}

const KINDS = ["change", "unit", "base"] as const;
const STATES = ["running", "finished"] as const;
const OUTCOMES = ["green", "red", "cannot-run"] as const;
const REASONS = ["not-found", "timeout", "cancelled", "no-directory", "spawn-error"] as const;

function checked<T extends string>(
  values: readonly T[],
  id: string,
  what: string,
  value: string,
): T {
  if (!isOneOf(values, value)) {
    throw new Error(`corrupt verify_runs ${id}: unknown ${what} ${value}`);
  }
  return value;
}

const repoRef = {
  root: v.string(),
  owner: v.string(),
  repo: v.string(),
  change: v.string(),
};

const targetJson = v.pipe(
  v.string(),
  v.parseJson(),
  v.variant("kind", [
    v.object({ kind: v.literal("change"), ref: v.object(repoRef) }),
    v.object({ kind: v.literal("unit"), ref: v.object({ ...repoRef, unit: v.string() }) }),
    v.object({
      kind: v.literal("base"),
      ref: v.object(repoRef),
      unit: v.exactOptional(v.string()),
      base: v.string(),
    }),
  ]),
);

function parseTarget(r: VerifyRunRow): VerifyTarget {
  const parsed = v.safeParse(targetJson, r.target);
  if (!parsed.success || parsed.output.kind !== r.target_kind) {
    throw new Error(
      `corrupt verify_runs ${r.id}: target does not match target kind ${r.target_kind}`,
    );
  }
  return parsed.output;
}

function toRun(r: VerifyRunRow): VerifyRun {
  const finished = r.state === "finished";
  return {
    id: idOf("verify-run", r.id),
    projectId: idOf("project", r.project_id),
    changeId: idOf("change", r.change_id),
    ...(r.unit_id === null ? {} : { unitId: idOf("unit", r.unit_id) }),
    ...(r.session_id === null ? {} : { sessionId: idOf("session", r.session_id) }),
    targetKind: checked(KINDS, r.id, "target kind", r.target_kind),
    target: parseTarget(r),
    ...(r.base_sha === null ? {} : { baseSha: r.base_sha }),
    command: r.command,
    timeoutMs: r.timeout_ms,
    state: checked(STATES, r.id, "state", r.state),
    ...(r.outcome === null ? {} : { outcome: checked(OUTCOMES, r.id, "outcome", r.outcome) }),
    ...(!finished || r.outcome === "cannot-run" ? {} : { exitCode: r.exit_code }),
    ...(r.signal === null && !(finished && r.outcome === "red") ? {} : { signal: r.signal }),
    ...(r.reason === null ? {} : { reason: checked(REASONS, r.id, "reason", r.reason) }),
    ...(r.duration_ms === null ? {} : { durationMs: r.duration_ms }),
    outputTail: r.output_tail ?? "",
    startedAt: new Date(r.started_at),
    ...(r.finished_at === null ? {} : { finishedAt: new Date(r.finished_at) }),
  };
}

export function createRunRepository(db: Kysely<VerifyDb>): RunRepository {
  const select = () => db.selectFrom("verify_runs").selectAll();
  return {
    async insert(run) {
      await db
        .insertInto("verify_runs")
        .values({
          id: run.id,
          project_id: run.projectId,
          change_id: run.changeId,
          unit_id: run.unitId ?? null,
          session_id: run.sessionId ?? null,
          target_kind: run.targetKind,
          target: JSON.stringify(run.target),
          base_sha: run.baseSha ?? null,
          command: run.command,
          timeout_ms: run.timeoutMs,
          state: run.state,
          outcome: null,
          exit_code: null,
          signal: null,
          reason: null,
          duration_ms: null,
          output_tail: null,
          started_at: run.startedAt.getTime(),
          finished_at: null,
        })
        .execute();
    },

    async finish(id, result) {
      const updated = await db
        .updateTable("verify_runs")
        .set({
          state: "finished",
          outcome: result.outcome,
          exit_code: result.exitCode ?? null,
          signal: result.signal ?? null,
          reason: result.reason ?? null,
          duration_ms: result.durationMs,
          output_tail: result.outputTail,
          finished_at: result.finishedAt.getTime(),
        })
        .where("id", "=", id)
        .where("state", "=", "running")
        .executeTakeFirst();
      return Number(updated.numUpdatedRows) > 0;
    },

    async get(id) {
      const row = await select().where("id", "=", id).executeTakeFirst();
      return row === undefined ? undefined : toRun(row);
    },

    async listByChange(changeId) {
      const rows = await select()
        .where("change_id", "=", changeId)
        .orderBy("started_at")
        .orderBy("id")
        .execute();
      return rows.map(toRun);
    },

    async findMemo(projectId, changeId, unitId, baseSha, command) {
      let q = select()
        .where("project_id", "=", projectId)
        .where("change_id", "=", changeId)
        .where("target_kind", "=", "base")
        .where("base_sha", "=", baseSha)
        .where("command", "=", command)
        .where("outcome", "in", ["green", "red"]);
      q = unitId === undefined ? q.where("unit_id", "is", null) : q.where("unit_id", "=", unitId);
      const row = await q.orderBy("started_at", "desc").orderBy("id", "desc").executeTakeFirst();
      return row === undefined ? undefined : toRun(row);
    },

    async listRunning() {
      const rows = await select().where("state", "=", "running").orderBy("started_at").execute();
      return rows.map(toRun);
    },
  };
}
