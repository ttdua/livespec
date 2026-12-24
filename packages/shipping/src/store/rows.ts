import { parseStoredJson, storedId } from "@livespec/store";
import * as v from "valibot";
import {
  isApprovalWaiting,
  type ShipProblem,
  type ShippedPull,
  type Shipment,
} from "../domain/shipment.ts";
import type { ShipmentTable } from "./schema.ts";

const Int = v.pipe(v.number(), v.integer());

const PullSchema = v.object({
  number: Int,
  url: v.string(),
  headSha: v.string(),
  base: v.string(),
  state: v.picklist(["open", "closed", "merged"]),
  checks: v.array(
    v.object({
      name: v.string(),
      state: v.picklist(["pending", "success", "failure"]),
      url: v.exactOptional(v.string()),
      required: v.exactOptional(v.literal(true)),
    }),
  ),
  pushedAt: Int,
});
const ProblemSchema = v.object({
  step: v.picklist(["publish", "main-clone", "record"]),
  code: v.string(),
  message: v.string(),
});

export function shipmentToRow(s: Shipment): ShipmentTable {
  const pull = s.pull;
  return {
    change_id: s.changeId,
    project_id: s.projectId,
    request_id: s.requestId,
    approved_head: s.approvedHead ?? null,
    version: s.version,
    stage: s.stage,
    pull:
      pull === undefined ? null : JSON.stringify({ ...pull, pushedAt: pull.pushedAt.getTime() }),
    merge_sha: "mergeSha" in s ? s.mergeSha : null,
    problem: s.problem === undefined ? null : JSON.stringify(s.problem),
    approval_waiting: isApprovalWaiting(s) ? 1 : null,
  };
}

function pullOf(text: string, owner: string): ShippedPull {
  const pull = parseStoredJson(PullSchema, text, owner);
  return { ...pull, pushedAt: new Date(pull.pushedAt) };
}

type StageData = Readonly<{
  pull: ShippedPull | undefined;
  mergeSha: string | null;
  problem: ShipProblem | undefined;
  isApprovalWaiting: boolean;
}>;

type Common = Pick<Shipment, "changeId" | "projectId" | "requestId" | "approvedHead" | "version">;

function required<T>(value: T | null | undefined, name: string, owner: string): T {
  if (value === null || value === undefined) throw new Error(`corrupt ${owner}: missing ${name}`);
  return value;
}

/** Only a `merging` row can hold the mark, and only as 1. */
function waitingOf(value: number | null, stage: string, owner: string): boolean {
  if (value === null) return false;
  if (value !== 1 || stage !== "merging") {
    throw new Error(`corrupt ${owner}: invalid waiting approval`);
  }
  return true;
}

function inStage(common: Common, stage: string, data: StageData, owner: string): Shipment {
  const base = data.problem === undefined ? common : { ...common, problem: data.problem };
  const optionalPull = data.pull === undefined ? {} : { pull: data.pull };
  const pull = () => required(data.pull, "pull", owner);
  const mergeSha = () => required(data.mergeSha, "merge commit", owner);
  switch (stage) {
    case "publishing":
    case "abandoned":
      return { ...base, stage, ...optionalPull };
    case "open":
      return { ...base, stage, pull: pull() };
    case "merging": {
      const merging = { ...base, stage, pull: pull() };
      return data.isApprovalWaiting ? { ...merging, approvalWaiting: true } : merging;
    }
    case "landing":
    case "merged":
      return { ...base, stage, pull: pull(), mergeSha: mergeSha() };
    case "unrecorded":
      return {
        ...base,
        stage,
        pull: pull(),
        mergeSha: mergeSha(),
        problem: required(data.problem, "problem", owner),
      };
    default:
      throw new Error(`corrupt ${owner}: invalid stage`);
  }
}

/** Throws, naming the change, when the row cannot be a shipment. */
export function rowToShipment(row: ShipmentTable): Shipment {
  const owner = `shipment ${row.change_id}`;
  const common: Common = {
    changeId: storedId("change", owner, row.change_id),
    projectId: storedId("project", owner, row.project_id),
    requestId: storedId("request", owner, row.request_id),
    ...(row.approved_head === null ? {} : { approvedHead: row.approved_head }),
    version: row.version,
  };
  const data: StageData = {
    pull: row.pull === null ? undefined : pullOf(row.pull, owner),
    mergeSha: row.merge_sha,
    problem: row.problem === null ? undefined : parseStoredJson(ProblemSchema, row.problem, owner),
    isApprovalWaiting: waitingOf(row.approval_waiting, row.stage, owner),
  };
  return inStage(common, row.stage, data, owner);
}
