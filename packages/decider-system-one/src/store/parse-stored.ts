import type { ModelRule } from "@livespec/decider";
import { EFFORTS, MODEL_TIERS, PROJECT_MODES } from "@livespec/contracts";
import { parseStoredJson, storedId } from "@livespec/store";
import * as v from "valibot";
import type { DeciderEntry } from "../domain/entry.ts";
import type { EffortParameters } from "../domain/effort-params.ts";
import type { DecisionKind, DecisionRecord, SessionTierRule } from "../domain/records.ts";
import type { TierParameters } from "../domain/tier-params.ts";
import type {
  DeciderEntriesTable,
  DecisionsTable,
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

const effortJson = v.object({
  params: paramsJson,
  level: v.picklist(EFFORTS),
  noop: v.boolean(),
  probabilities: v.exactOptional(v.record(v.picklist(EFFORTS), finite)),
  score: v.exactOptional(finite),
});

const tierParamsRow = v.object({
  mode: v.picklist(PROJECT_MODES, "not a project mode"),
  basic_max: v.nullable(finite),
  broad_max: finite,
  frontier_min: v.nullable(finite),
});

const TIER_RULES = [
  "cut",
  "answered-tier",
  "answered-model",
  "tier-down",
  "frontier",
  "below-threshold",
  "fix-round-four",
] as const satisfies readonly (SessionTierRule | ModelRule)[];

/** Fails typecheck when a rule is added to `SessionTierRule` or `ModelRule` but not to `TIER_RULES`. */
type MissingTierRule = Exclude<SessionTierRule | ModelRule, (typeof TIER_RULES)[number]>;
const everyRuleListed: [MissingTierRule] extends [never] ? true : never = true;
void everyRuleListed;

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
  rule: v.picklist(TIER_RULES),
  modelProbabilities: v.exactOptional(v.array(finite)),
});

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
export function parseStoredDecision(row: DecisionsTable): DecisionRecord {
  const owner = `decision ${row.id}`;
  const occurredAt = new Date(row.occurred_at);
  if (Number.isNaN(occurredAt.getTime())) throw corrupt(owner, ["occurredAt: must be an ISO date"]);
  const kind = v.safeParse(kindSchema, row.kind);
  if (!kind.success) throw corrupt(owner, describeIssues(kind.issues, "kind: "));
  const effort =
    row.effort === null ? undefined : parseStoredJson(effortJson, row.effort, `${owner}: effort`);
  const tier =
    row.tier === null ? undefined : parseStoredJson(tierJson, row.tier, `${owner}: tier`);
  return {
    id: row.id,
    projectId: storedId("project", owner, row.project_id),
    ...(row.change_id === null ? {} : { changeId: storedId("change", owner, row.change_id) }),
    ...(row.session_id === null ? {} : { sessionId: storedId("session", owner, row.session_id) }),
    ...(row.milestone_id === null ? {} : { milestoneId: row.milestone_id }),
    kind: kind.output,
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
  };
}
