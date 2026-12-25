import { isMergeUnseen, type Shipment } from "../domain/shipment.ts";
import { misfitProblem } from "../domain/problems.ts";
import { approvalLeft, mergeSeen } from "../domain/transitions.ts";
import type { ShippingDeps } from "./deps.ts";
import { fetchPullState, logFailedRead } from "./read-pull.ts";
import { saveOrReload } from "./write.ts";

/**
 * Reads the pull request of a shipment whose merge commit the clone did not know again, and stores
 * its merged head once the commit arrived. Every other shipment is answered as it is. Call it
 * inside the queue of the change.
 */
export async function lookForMerge(deps: ShippingDeps, s: Shipment): Promise<Shipment> {
  if (!isMergeUnseen(s)) return s;
  const target = await deps.forge.forProject(s.projectId);
  const read = target.ok ? await fetchPullState(deps, target.value, s, s.pull) : target;
  if (!read.ok) {
    logFailedRead(deps, s.changeId, read.error.code);
    return s;
  }
  const { pull, mergeSha, isMergeUnseen: isStillUnseen } = read.value;
  if (isStillUnseen || mergeSha === undefined) return s;
  const head = await deps.repo.head(s.changeId);
  if (!head.ok && head.error.code !== "not-found") {
    deps.logger.warn("change branch not readable", { changeId: s.changeId, code: head.error.code });
    return s;
  }
  const isHead = head.ok && head.value === pull.headSha;
  if (isHead && pull.headSha === s.pull.headSha) return s;
  const problem = misfitProblem(isHead ? "merge-commit-missing" : "head-moved");
  const seen = mergeSeen(s, pull, problem);
  const left = read.value.approvalLeft;
  const next = left === undefined ? seen : approvalLeft(seen, left);
  return (await saveOrReload(deps, s, next)).shipment;
}
