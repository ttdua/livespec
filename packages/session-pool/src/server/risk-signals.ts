import { riskSignalsOf, type RiskSignal, type Work } from "@livespec/decider";
import { errorName } from "../error-name.ts";
import type { SessionRecord } from "../store/index.ts";
import type { SessionPoolDeps } from "./deps.ts";

/** What the derivation needs of the pool core. */
type RiskCore = { readonly deps: Pick<SessionPoolDeps, "riskFiles" | "logger"> };

/** The work marked risky when a signal is present; never clears an existing mark. */
export function withRisk(work: Work, signals: readonly RiskSignal[]): Work {
  return signals.length === 0 ? work : { ...work, risky: true };
}

/**
 * The risk signals of a session now: an implementer's own files, a change's main session
 * reads the files of its units. A failed read yields none, so the decision still happens.
 */
export async function sessionRiskSignals(
  core: RiskCore,
  r: SessionRecord,
): Promise<readonly RiskSignal[]> {
  if (r.work.kind === "implementer") return riskSignalsOf(r.work.files);
  if (r.role !== "main" || r.subject.kind !== "change") return [];
  try {
    return riskSignalsOf(await core.deps.riskFiles(r.subject));
  } catch (error) {
    core.deps.logger.warn("risk files unavailable, deciding without risk signals", {
      sessionId: r.id,
      error: errorName(error),
    });
    return [];
  }
}
