import { BUILD_MODES, CAPABILITY_TAGS, DIFFICULTIES } from "@livespec/contracts";
import { parseStoredJson, storedId } from "@livespec/store";
import * as v from "valibot";
import type {
  Amendment,
  Receipt,
  Unit,
  UnitClassification,
  UnitContract,
  UnitPlan,
  VerifyResult,
} from "../domain/unit.ts";
import type { UnitAmendmentTable, UnitPlanTable, UnitReceiptTable, UnitTable } from "./schema.ts";

const Int = v.pipe(v.number(), v.integer());
const Str = v.string();
const ContractSchema = v.object({
  covers: v.array(Str),
  scenarios: v.array(v.object({ requirementId: Str, name: Str })),
  files: v.array(Str),
  depends: v.array(Str),
  verify: Str,
});
const ClassificationSchema = v.object({
  difficulty: v.picklist(DIFFICULTIES),
  tags: v.array(v.picklist(CAPABILITY_TAGS)),
  buildMode: v.picklist(BUILD_MODES),
  buildModeBy: v.picklist(["main-agent", "decider", "rules", "user"]),
});
const LockSchema = v.object({ at: Int, phaseId: Str, iteration: Int });
const RunSchema = v.object({
  runId: v.optional(Str),
  outcome: v.picklist(["green", "red", "cannot-run"]),
  exitCode: v.optional(v.nullable(Int)),
  reason: v.optional(Str),
  outputTail: Str,
});
const ReceiptBodySchema = v.object({
  kind: v.picklist(["start", "finish"]),
  digest: Str,
  sha: Str,
  run: RunSchema,
  round: v.optional(Int),
  outcome: v.picklist(["green", "red"]),
  commits: v.optional(v.array(Str)),
  merge: v.optional(
    v.union([
      v.object({ sha: Str, skipped: v.optional(v.literal(true)) }),
      v.object({ conflict: v.array(Str) }),
    ]),
  ),
  changeRun: v.optional(RunSchema),
  sessionId: v.optional(Str),
  actor: v.picklist(["agent", "application"]),
});
const AmendmentBodySchema = v.object({
  op: v.picklist(["edit", "add", "drop"]),
  contract: v.optional(ContractSchema),
  difficulty: v.optional(v.picklist(DIFFICULTIES)),
  reason: Str,
});

type RunJson = v.InferOutput<typeof RunSchema>;

function runOf(owner: string, r: RunJson): VerifyResult {
  return {
    ...(r.runId === undefined ? {} : { runId: storedId("verify-run", owner, r.runId) }),
    outcome: r.outcome,
    ...(r.exitCode === undefined ? {} : { exitCode: r.exitCode }),
    ...(r.reason === undefined ? {} : { reason: r.reason }),
    outputTail: r.outputTail,
  };
}

function mergeOf(m: NonNullable<v.InferOutput<typeof ReceiptBodySchema>["merge"]>) {
  if ("conflict" in m) return m;
  return m.skipped === undefined ? { sha: m.sha } : { sha: m.sha, skipped: true as const };
}

function contractOf(owner: string, c: v.InferOutput<typeof ContractSchema>): UnitContract {
  return {
    ...c,
    covers: c.covers.map((id) => storedId("doc", owner, id)),
    scenarios: c.scenarios.map((s) => ({
      requirementId: storedId("doc", owner, s.requirementId),
      name: s.name,
    })),
  };
}

export function planToRow(plan: UnitPlan): UnitPlanTable {
  return {
    change_id: plan.changeId,
    project_id: plan.projectId,
    change_name: plan.changeName,
    version: plan.version,
    revision: plan.revision,
    revised_at: plan.revisedAt.getTime(),
    base_sha: plan.baseSha ?? null,
    lock:
      plan.lock === undefined ? null : JSON.stringify({ ...plan.lock, at: plan.lock.at.getTime() }),
  };
}

export function rowToPlan(row: UnitPlanTable): UnitPlan {
  const owner = `unit plan ${row.change_id}`;
  const lock =
    row.lock === null ? undefined : parseStoredJson(LockSchema, row.lock, `${owner} lock`);
  return {
    changeId: storedId("change", owner, row.change_id),
    projectId: storedId("project", owner, row.project_id),
    changeName: row.change_name,
    version: row.version,
    revision: row.revision,
    revisedAt: new Date(row.revised_at),
    ...(row.base_sha === null ? {} : { baseSha: row.base_sha }),
    ...(lock === undefined ? {} : { lock: { ...lock, at: new Date(lock.at) } }),
  };
}

export function unitToRow(unit: Unit): UnitTable {
  return {
    id: unit.id,
    change_id: unit.changeId,
    name: unit.name,
    version: unit.version,
    position: unit.position,
    contract: JSON.stringify(unit.contract),
    classification: JSON.stringify(unit.classification),
    digest: unit.digest,
    locked_digest: unit.lockedDigest ?? null,
    dropped: unit.dropped ? 1 : 0,
    budget_from: unit.budgetFrom,
    stuck_request_id: unit.stuckRequestId ?? null,
  };
}

export function rowToUnit(row: UnitTable): Unit {
  const owner = `unit ${row.id}`;
  const classification: UnitClassification = parseStoredJson(
    ClassificationSchema,
    row.classification,
    `${owner} classification`,
  );
  return {
    id: storedId("unit", owner, row.id),
    changeId: storedId("change", owner, row.change_id),
    name: row.name,
    version: row.version,
    position: row.position,
    contract: contractOf(owner, parseStoredJson(ContractSchema, row.contract, `${owner} contract`)),
    classification,
    digest: row.digest,
    ...(row.locked_digest === null ? {} : { lockedDigest: row.locked_digest }),
    dropped: row.dropped !== 0,
    budgetFrom: row.budget_from,
    ...(row.stuck_request_id === null
      ? {}
      : { stuckRequestId: storedId("request", owner, row.stuck_request_id) }),
  };
}

export function receiptToRow(receipt: Receipt, changeId: string): UnitReceiptTable {
  const { unitId: _u, seq: _s, at: _a, ...body } = receipt;
  return {
    unit_id: receipt.unitId,
    seq: receipt.seq,
    change_id: changeId,
    body: JSON.stringify(body),
    at: receipt.at.getTime(),
  };
}

export function rowToReceipt(row: UnitReceiptTable): Receipt {
  const owner = `unit receipt ${row.unit_id}/${row.seq}`;
  const b = parseStoredJson(ReceiptBodySchema, row.body, owner);
  return {
    unitId: storedId("unit", owner, row.unit_id),
    seq: row.seq,
    kind: b.kind,
    digest: b.digest,
    sha: b.sha,
    run: runOf(owner, b.run),
    ...(b.round === undefined ? {} : { round: b.round }),
    outcome: b.outcome,
    ...(b.commits === undefined ? {} : { commits: b.commits }),
    ...(b.merge === undefined ? {} : { merge: mergeOf(b.merge) }),
    ...(b.changeRun === undefined ? {} : { changeRun: runOf(owner, b.changeRun) }),
    ...(b.sessionId === undefined ? {} : { sessionId: storedId("session", owner, b.sessionId) }),
    actor: b.actor,
    at: new Date(row.at),
  };
}

export function amendmentToRow(a: Amendment): UnitAmendmentTable {
  return {
    id: a.id,
    change_id: a.changeId,
    unit_name: a.unitName,
    request_id: a.requestId,
    body: JSON.stringify({
      op: a.op,
      ...(a.contract === undefined ? {} : { contract: a.contract }),
      ...(a.difficulty === undefined ? {} : { difficulty: a.difficulty }),
      reason: a.reason,
    }),
    state: a.state,
  };
}

const STATES = ["pending", "applied", "rejected"] as const;

export function rowToAmendment(row: UnitAmendmentTable): Amendment {
  const owner = `unit amendment ${row.id}`;
  const b = parseStoredJson(AmendmentBodySchema, row.body, owner);
  const state = STATES.find((s) => s === row.state);
  if (state === undefined) throw new Error(`corrupt ${owner}: invalid state`);
  return {
    id: row.id,
    changeId: storedId("change", owner, row.change_id),
    unitName: row.unit_name,
    op: b.op,
    ...(b.contract === undefined ? {} : { contract: contractOf(owner, b.contract) }),
    ...(b.difficulty === undefined ? {} : { difficulty: b.difficulty }),
    reason: b.reason,
    requestId: storedId("request", owner, row.request_id),
    state,
  };
}
