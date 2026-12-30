import type { ChangeId, Span } from "@livespec/contracts";
import { readRepo } from "./deps.ts";
import { logPortFailure } from "./port-effects.ts";
import { briefReplacement, openAndBrief, type SessionDeps } from "./start.ts";

const errorName = (error: unknown): string => (error instanceof Error ? error.name : "unknown");

/** Continues the main session of one change as it is stored now; refused port calls are logged. */
async function continueMainSession(deps: SessionDeps, span: Span, id: ChangeId): Promise<void> {
  const change = await readRepo(deps).get(id);
  if (change?.state.stage !== "started") return;
  if (!change.state.mainSessionOpened) {
    await openAndBrief(deps, span, change);
    return;
  }
  const answer = await deps.sessions.replaceEnded(id);
  if (!answer.ok) {
    logPortFailure(deps, "MainSessions.replaceEnded", change, answer.error.code);
    return;
  }
  const recorded = await briefReplacement(deps, span, id, "application", answer.value);
  if (recorded !== undefined && !recorded.ok) {
    deps.logger.warn("session replacement not recorded", {
      changeId: id,
      code: recorded.error.code,
    });
  }
}

async function startedChanges(deps: SessionDeps): Promise<readonly ChangeId[]> {
  try {
    return (await readRepo(deps).started()).map((change) => change.id);
  } catch (error) {
    deps.logger.error("started changes not listed", { error: errorName(error) });
    return [];
  }
}

/** `ChangesService.continueMainSessions`. */
export async function continueMainSessions(deps: SessionDeps): Promise<void> {
  for (const id of await startedChanges(deps)) {
    try {
      await deps.tracer.span(
        "changes.continueMainSession",
        (span) => continueMainSession(deps, span, id),
        { "change.id": id },
      );
    } catch (error) {
      deps.logger.error("main session not continued", { changeId: id, error: errorName(error) });
    }
  }
}
