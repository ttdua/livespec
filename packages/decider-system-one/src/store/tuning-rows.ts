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

/** Row codecs for the tuning tables: domain values to rows. Dates are stored as ISO text. Reads go through `parse-tuning.ts`. */
export function targetToRow(t: TargetMix): TuningTargetsTable {
  return {
    mode: t.mode,
    kind: t.kind,
    shares: JSON.stringify(t.shares),
    set_at: t.setAt.toISOString(),
  };
}

export function policyToRow(p: TuningPolicy): TuningPolicyTable {
  return { id: 1, policy: JSON.stringify(p) };
}

/** `Date` fields serialize to ISO text through `JSON.stringify`. */
export function stateToRow(s: TuningState): TuningStateTable {
  const { parameter, mode, ...rest } = s;
  return { parameter, mode, state: JSON.stringify(rest) };
}

export function historyToRow(e: TuningHistoryEntry): TuningHistoryTable {
  return {
    id: e.id,
    parameter: e.parameter,
    mode: e.mode,
    cause: e.cause,
    applied: e.applied ? 1 : 0,
    from_value: JSON.stringify(e.from),
    to_value: JSON.stringify(e.to),
    at: e.at.toISOString(),
    metrics: JSON.stringify(e.metrics),
    reverts_id: e.revertsId ?? null,
    line: e.line,
  };
}
