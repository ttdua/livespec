import { PROJECT_MODES } from "@livespec/contracts";
import { parseStoredJson } from "@livespec/store";
import * as v from "valibot";
import type {
  TargetMix,
  TuningHistoryEntry,
  TuningPolicy,
  TuningState,
} from "../domain/tuning/types.ts";
import type {
  TuningHistoryTable,
  TuningPolicyTable,
  TuningStateTable,
  TuningTargetsTable,
} from "./schema.ts";

const finite = v.pipe(v.number(), v.finite());
const mode = v.picklist(PROJECT_MODES, "not a project mode");
const parameter = v.picklist(["effort-cuts", "tier-cuts", "lower-margin"], "not a parameter");
const cause = v.picklist(["tune", "revert", "undo", "user", "drift"], "not a cause");
const date = v.pipe(
  v.string(),
  v.isoTimestamp("must be an ISO date"),
  v.transform((s) => new Date(s)),
);

const effortShares = v.strictObject({
  low: finite,
  medium: finite,
  high: finite,
  xhigh: finite,
});
const tierShares = v.strictObject({ basic: finite, broad: finite, deep: finite, frontier: finite });

/** Every field is required: a stored policy missing one is corrupt. */
const policyJson = v.strictObject({
  window: finite,
  minWindow: finite,
  cooldown: finite,
  band: finite,
  frontierBand: finite,
  anchor: finite,
  qualityGap: finite,
  roundsGap: finite,
  minUnits: finite,
  raisedMax: finite,
  flipFlopMax: finite,
  marginStep: finite,
  marginMax: finite,
});

const stateJson = v.strictObject({
  lastChangeAt: v.exactOptional(date),
  pending: v.exactOptional(v.strictObject({ at: date, reason: v.exactOptional(v.string()) })),
  drift: v.exactOptional(v.strictObject({ reason: v.string() })),
  awaitingCheck: v.exactOptional(v.strictObject({ entryId: v.string(), at: date })),
  rejectedMargin: v.exactOptional(finite),
  lastRefused: v.exactOptional(v.string()),
});

const tunedValueJson = v.union([
  v.strictObject({ lowMax: finite, mediumMax: finite, highMax: finite }),
  v.strictObject({
    basicMax: v.exactOptional(finite),
    broadMax: finite,
    frontierMin: v.exactOptional(finite),
  }),
  v.strictObject({ lowerMargin: finite }),
]);

const guardPair = v.strictObject({
  lower: v.string(),
  higher: v.string(),
  lowerGreen: v.exactOptional(finite),
  higherGreen: v.exactOptional(finite),
  lowerRounds: v.exactOptional(finite),
  higherRounds: v.exactOptional(finite),
  lowerUnits: finite,
  higherUnits: finite,
});

const metricsJson = v.strictObject({
  distance: v.exactOptional(finite),
  mix: v.exactOptional(v.record(v.string(), finite)),
  guard: v.exactOptional(
    v.strictObject({ pairs: v.array(guardPair), raisedShare: v.exactOptional(finite) }),
  ),
  flipFlopShare: v.exactOptional(finite),
  reason: v.exactOptional(v.string()),
});

const flag = v.picklist([0, 1], "must be 0 or 1");

/** Parses a stored target row; throws `corrupt tuning target <mode> <kind>: …` on any defect. */
export function parseStoredTarget(row: TuningTargetsTable): TargetMix {
  const owner = `tuning target ${row.mode} ${row.kind}`;
  const m = v.parse(mode, row.mode);
  const setAt = v.safeParse(date, row.set_at);
  if (!setAt.success) throw new Error(`corrupt ${owner}: set_at: must be an ISO date`);
  if (row.kind === "effort") {
    return {
      mode: m,
      kind: "effort",
      shares: parseStoredJson(effortShares, row.shares, owner),
      setAt: setAt.output,
    };
  }
  if (row.kind === "tier") {
    return {
      mode: m,
      kind: "tier",
      shares: parseStoredJson(tierShares, row.shares, owner),
      setAt: setAt.output,
    };
  }
  throw new Error(`corrupt ${owner}: kind: must be effort or tier`);
}

export function parseStoredPolicy(row: TuningPolicyTable): TuningPolicy {
  return parseStoredJson(policyJson, row.policy, "tuning policy");
}

export function parseStoredState(row: TuningStateTable): TuningState {
  const owner = `tuning state ${row.parameter} ${row.mode}`;
  const head = v.safeParse(v.object({ parameter, mode }), row);
  if (!head.success) throw new Error(`corrupt ${owner}: not a known parameter or mode`);
  return { ...head.output, ...parseStoredJson(stateJson, row.state, owner) };
}

export function parseStoredHistory(row: TuningHistoryTable): TuningHistoryEntry {
  const owner = `tuning history ${row.id}`;
  const head = v.safeParse(v.object({ parameter, mode, cause, applied: flag, at: date }), row);
  if (!head.success) {
    const [issue] = head.issues;
    const path = v.getDotPath(issue);
    throw new Error(`corrupt ${owner}: ${path === null ? "" : `${path}: `}${issue.message}`);
  }
  const { applied, ...fields } = head.output;
  return {
    id: row.id,
    ...fields,
    applied: applied === 1,
    from: parseStoredJson(tunedValueJson, row.from_value, `${owner}: from`),
    to: parseStoredJson(tunedValueJson, row.to_value, `${owner}: to`),
    metrics: parseStoredJson(metricsJson, row.metrics, `${owner}: metrics`),
    ...(row.reverts_id === null ? {} : { revertsId: row.reverts_id }),
    line: row.line,
  };
}
