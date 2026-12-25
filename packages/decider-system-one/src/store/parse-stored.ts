import { knownSignals, type ModelRule } from "@livespec/decider";
import { EFFORTS, MODEL_TIERS, PROJECT_MODES, SESSION_ROLES } from "@livespec/contracts";
import { parseStoredJson, storedId } from "@livespec/store";
import * as v from "valibot";
import type { DeciderEntry } from "../domain/entry.ts";
import type { EffortParameters } from "../domain/effort-params.ts";
import type { DecisionKind, DecisionRecord, SessionTierRule } from "../domain/records.ts";
import { EFFORT_TRIGGER_KINDS } from "../domain/triggers.ts";
import type { TierParameters } from "../domain/tier-params.ts";
import type {
  DeciderEntriesTable,
  DecisionsTable,
  DecisionTriggersTable,
  EffortParamsTable,
  TierParamsTable,
} from "./schema.ts";

const KINDS = [
  "session",
  "effort",
  "build-mode",
  "scoring",
] as const satisfies readonly DecisionKind[];

const finite = v.pipe(v.number(), v.finite());

const entryRow = v.object({
  enabled: v.picklist([0, 1], "must be 0 or 1"),
  timeout_ms: v.pipe(v.number("must be a positive integer"), v.integer(), v.minValue(1)),
  position: v.pipe(v.number("must be an integer"), v.integer()),
});

const paramsRow = v.object({
  mode: v.picklist(PROJECT_MODES, "not a project mode"),
  low_max: finite,
  medium_max: finite,
  high_max: finite,
  lower_margin: finite,
});

const paramsJson = v.object({
  mode: v.picklist(PROJECT_MODES),
  lowMax: finite,
  mediumMax: finite,
  highMax: finite,
  lowerMargin: finite,
});

const riskJson = v.object({
  /** Lenient: a retired signal name is dropped on read instead of corrupting the row. */
  signals: v.pipe(
    v.array(v.string()),
    v.transform((names) => knownSignals(names)),
  ),
  probabilities: v.exactOptional(
    v.object({
      irreversible: v.exactOptional(finite),
      security: v.exactOptional(finite),
    }),
  ),
  threshold: finite,
  floor: v.exactOptional(
    v.object({
      from: v.picklist(EFFORTS),
      cause: v.picklist(["signal", "answer", "signal-and-answer"]),
    }),
  ),
});

const effortJson = v.object({
  params: paramsJson,
  level: v.picklist(EFFORTS),
  noop: v.boolean(),
  probabilities: v.exactOptional(v.record(v.picklist(EFFORTS), finite)),
  score: v.exactOptional(finite),
  risk: v.exactOptional(riskJson),
});

const tierParamsRow = v.object({
  mode: v.picklist(PROJECT_MODES, "not a project mode"),
  basic_max: v.nullable(finite),
  broad_max: finite,
  frontier_min: v.nullable(finite),
});

/** `satisfies Record` fails typecheck when a rule is added or removed in `SessionTierRule` or `ModelRule`. */
const TIER_RULES = {
  cut: "cut",
  "answered-tier": "answered-tier",
  "answered-model": "answered-model",
  "tier-up": "tier-up",
  "tier-down": "tier-down",
  frontier: "frontier",
  "below-threshold": "below-threshold",
  "fix-round-four": "fix-round-four",
} as const satisfies Record<SessionTierRule | ModelRule, SessionTierRule | ModelRule>;

const tierSchema = v.picklist(MODEL_TIERS);
const tierProbabilities = v.record(tierSchema, finite);

const tierJson = v.strictObject({
  offeredTiers: v.array(tierSchema),
  tierProbabilities: v.exactOptional(tierProbabilities),
  tierScore: v.exactOptional(finite),
  cutPoints: v.strictObject({
    mode: v.picklist(PROJECT_MODES),
    basicMax: v.exactOptional(finite),
    broadMax: finite,
    frontierMin: v.exactOptional(finite),
  }),
  requested: tierSchema,
  used: v.exactOptional(tierSchema),
  rule: v.enum(TIER_RULES),
  modelProbabilities: v.exactOptional(v.array(finite)),
});

const modeColumn = v.nullable(v.picklist(PROJECT_MODES, "not a project mode"));
const roleColumn = v.nullable(v.picklist(SESSION_ROLES, "not a session role"));
const triggerKindColumn = v.picklist(EFFORT_TRIGGER_KINDS, "not a trigger kind");

const countColumn = v.nullable(finite);

const kindSchema = v.picklist(KINDS, `must be one of ${KINDS.join(", ")}`);
const failedEntriesJson = v.array(v.string(), "must be an array of strings");

function corrupt(owner: string, problems: readonly string[]): Error {
  return new Error(`corrupt ${owner}: ${problems.join("; ")}`);
}

function describeIssues(issues: readonly v.BaseIssue<unknown>[], prefix: string): string[] {
  return issues.map((issue) => {
    const path = v.getDotPath(issue);
    return `${prefix}${path === null ? "" : `${path}: `}${issue.message}`;
  });
}

/** Parses a stored entry row; throws `corrupt decider <id>: …` on any defect. */
export function parseStoredEntry(row: DeciderEntriesTable): DeciderEntry {
  const parsed = v.safeParse(entryRow, row);
  if (!parsed.success) throw corrupt(`decider ${row.id}`, describeIssues(parsed.issues, ""));
  return {
    id: row.id,
    url: row.url,
    model: row.model,
    keyEnv: row.key_env,
    timeoutMs: parsed.output.timeout_ms,
    enabled: parsed.output.enabled === 1,
    position: parsed.output.position,
  };
}

/** Parses a stored parameter row; throws `corrupt effort parameters <mode>: …` on any defect. */
export function parseStoredParameters(row: EffortParamsTable): EffortParameters {
  const parsed = v.safeParse(paramsRow, row);
  if (!parsed.success) {
    throw corrupt(`effort parameters ${row.mode}`, describeIssues(parsed.issues, ""));
  }
  const p = parsed.output;
  return {
    mode: p.mode,
    lowMax: p.low_max,
    mediumMax: p.medium_max,
    highMax: p.high_max,
    lowerMargin: p.lower_margin,
  };
}

/** Parses a stored tier parameter row; throws `corrupt tier parameters <mode>: …` on any defect. */
export function parseStoredTierParameters(row: TierParamsTable): TierParameters {
  const parsed = v.safeParse(tierParamsRow, row);
  if (!parsed.success) {
    throw corrupt(`tier parameters ${row.mode}`, describeIssues(parsed.issues, ""));
  }
  const p = parsed.output;
  return {
    mode: p.mode,
    ...(p.basic_max === null ? {} : { basicMax: p.basic_max }),
    broadMax: p.broad_max,
    ...(p.frontier_min === null ? {} : { frontierMin: p.frontier_min }),
  };
}

/** Parses a stored decision row; throws `corrupt decision <id>: …` on the first defect. */
export function parseStoredDecision(
  row: DecisionsTable,
  storedTriggers: readonly DecisionTriggersTable[],
): DecisionRecord {
  const owner = `decision ${row.id}`;
  const occurredAt = new Date(row.occurred_at);
  if (Number.isNaN(occurredAt.getTime())) throw corrupt(owner, ["occurredAt: must be an ISO date"]);
  const kind = v.safeParse(kindSchema, row.kind);
  if (!kind.success) throw corrupt(owner, describeIssues(kind.issues, "kind: "));
  const mode = v.safeParse(modeColumn, row.mode);
  if (!mode.success) throw corrupt(owner, describeIssues(mode.issues, "mode: "));
  const role = v.safeParse(roleColumn, row.role);
  if (!role.success) throw corrupt(owner, describeIssues(role.issues, "role: "));
  const triggers = storedTriggers.map((t) => {
    const parsed = v.safeParse(triggerKindColumn, t.kind);
    if (!parsed.success) throw corrupt(owner, describeIssues(parsed.issues, "triggers: "));
    return { kind: parsed.output, id: t.trigger_id };
  });
  const rubricVersion = v.safeParse(countColumn, row.rubric_version);
  if (!rubricVersion.success) {
    throw corrupt(owner, describeIssues(rubricVersion.issues, "rubricVersion: "));
  }
  const briefChars = v.safeParse(countColumn, row.brief_chars);
  if (!briefChars.success) throw corrupt(owner, describeIssues(briefChars.issues, "briefChars: "));
  const effort =
    row.effort === null ? undefined : parseStoredJson(effortJson, row.effort, `${owner}: effort`);
  const tier =
    row.tier === null ? undefined : parseStoredJson(tierJson, row.tier, `${owner}: tier`);
  return {
    id: row.id,
    projectId: storedId("project", owner, row.project_id),
    ...(row.change_id === null ? {} : { changeId: storedId("change", owner, row.change_id) }),
    ...(row.session_id === null ? {} : { sessionId: storedId("session", owner, row.session_id) }),
    kind: kind.output,
    ...(mode.output === null ? {} : { mode: mode.output }),
    ...(role.output === null ? {} : { role: role.output }),
    ...(triggers.length === 0 ? {} : { triggers }),
    requestId: row.request_id,
    occurredAt,
    entry: row.entry,
    failedEntries: parseStoredJson(
      failedEntriesJson,
      row.failed_entries,
      `${owner}: failedEntries`,
    ),
    answer:
      row.answer === null
        ? undefined
        : parseStoredJson(v.unknown(), row.answer, `${owner}: answer`),
    reason: row.reason,
    ...(effort === undefined ? {} : { effort }),
    ...(tier === undefined ? {} : { tier }),
    ...(row.answered_by === null ? {} : { answeredBy: row.answered_by }),
    ...(rubricVersion.output === null ? {} : { rubricVersion: rubricVersion.output }),
    ...(briefChars.output === null ? {} : { briefChars: briefChars.output }),
  };
}
