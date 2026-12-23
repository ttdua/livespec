import { idOf, type ChangeId, type UnitId, type UsageRecord } from "@livespec/contracts";
import { usageRecord } from "../testing.ts";
import type { RecordCost } from "../../src/domain/cost.ts";
import type {
  AttemptFact,
  ChangeFact,
  DecisionFact,
  RequestFact,
  ReviewFact,
} from "../../src/domain/facts.ts";

export const T0 = Date.UTC(2026, 11, 1, 0, 0, 0);
export const HOUR = 3_600_000;
export const at = (ms: number) => new Date(T0 + ms);
export const change = (raw: string): ChangeId => idOf("change", raw);
export const unit = (raw: string): UnitId => idOf("unit", raw);

const project = idOf("project", "proj-a");
let seq = 0;
const eventId = () => idOf("event", `ev-${(seq += 1)}`);

export const changeFact = (o: Partial<ChangeFact> & Pick<ChangeFact, "kind">): ChangeFact => ({
  eventId: eventId(),
  projectId: project,
  changeId: change("c1"),
  at: at(0),
  ...o,
});

export const requestFact = (o: Partial<RequestFact> = {}): RequestFact => ({
  requestId: idOf("request", `r-${(seq += 1)}`),
  projectId: project,
  kind: "question",
  openedAt: at(0),
  ...o,
});

export const reviewFact = (o: Partial<ReviewFact> = {}): ReviewFact => ({
  eventId: eventId(),
  projectId: project,
  changeId: change("c1"),
  phaseKind: "review",
  round: 1,
  findings: 0,
  at: at(0),
  ...o,
});

export const attemptFact = (o: Partial<AttemptFact> = {}): AttemptFact => ({
  eventId: eventId(),
  projectId: project,
  changeId: change("c1"),
  unitId: unit("u1"),
  round: 1,
  outcome: "green",
  at: at(0),
  ...o,
});

export const decisionFact = (o: Partial<DecisionFact> = {}): DecisionFact => ({
  eventId: eventId(),
  projectId: project,
  decision: "session",
  entry: "jev",
  failedEntries: [],
  at: at(0),
  ...o,
});

/** Test cost function: the `input` token count is the cost in nano-USD. */
export const costByInput = (r: UsageRecord): RecordCost => ({
  kind: "priced",
  nanoUsd: r.tokens.input,
  source: "registry",
});

export const unpricedCost = (): RecordCost => ({ kind: "unpriced" });

let recSeq = 0;
/** A usage record with a unique id; `cost` is the input token count. */
export const rec = (o: Partial<UsageRecord> & { cost?: number } = {}): UsageRecord => {
  const { cost, ...rest } = o;
  return usageRecord({
    id: idOf("usage-record", `ur-${(recSeq += 1)}`),
    ...rest,
    tokens: { input: cost ?? 0, output: 0, cacheRead: 0, cacheWrite: 0, ...rest.tokens },
  });
};
