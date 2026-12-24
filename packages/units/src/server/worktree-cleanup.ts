import type { ChangeId } from "@livespec/contracts";
import type { UnitsServiceDeps } from "./deps.ts";
import { readState } from "./run-command.ts";
import { hasOpenStart } from "../domain/status.ts";
import { doneNamesIn, statusesOf } from "./unit-statuses.ts";

/**
 * Removes the worktree and branch of every done unit of the change that has no start receipt after
 * its last finish receipt, best effort: a crash after a green finish's commit leaves its worktree
 * behind, and `remove` is idempotent. A failure is logged with ids and a code only and never fails
 * the command.
 */
export async function cleanDoneWorktrees(
  deps: UnitsServiceDeps,
  changeId: ChangeId,
): Promise<void> {
  try {
    const state = await readState(deps, changeId);
    if (state.plan === undefined) return;
    const done = doneNamesIn(state.units, await statusesOf(deps, changeId, state));
    for (const unit of state.units) {
      const receipts = state.receipts.filter((r) => r.unitId === unit.id);
      if (!done.has(unit.name) || hasOpenStart(receipts)) continue;
      try {
        await deps.workspace.remove(changeId, unit.name);
      } catch {
        warnCleanup(deps, changeId, unit.id);
      }
    }
  } catch {
    deps.logger.warn("units worktree cleanup failed", {
      changeId,
      code: "unit-worktree-cleanup-failed",
    });
  }
}

const warnCleanup = (deps: UnitsServiceDeps, changeId: ChangeId, unitId: string): void =>
  deps.logger.warn("units worktree cleanup failed", {
    changeId,
    unitId,
    code: "unit-worktree-cleanup-failed",
  });
