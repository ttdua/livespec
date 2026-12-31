import { ok, type ChangeId, type Span } from "@livespec/contracts";
import type { Actor } from "../domain/change.ts";
import { decideProgress } from "../domain/lifecycle.ts";
import type { ProgressReport } from "./changes-service.ts";
import type { ChangesServiceDeps } from "./deps.ts";
import { fromDecision, noFacts, runCommand, type ChangeResult } from "./run-command.ts";

export async function recordProgress(
  deps: ChangesServiceDeps,
  span: Span,
  id: ChangeId,
  report: ProgressReport,
  actor: Actor,
): Promise<ChangeResult<void>> {
  const ran = await runCommand(deps, span, id, {
    actor,
    gather: noFacts,
    decide: (change, _facts, { f }) => fromDecision(decideProgress(change, report, f)),
  });
  return ran.result.ok ? ok(undefined) : ran.result;
}
