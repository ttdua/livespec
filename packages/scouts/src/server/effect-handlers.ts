import { parseId, type SessionId } from "@livespec/contracts";
import { renderDataBlock } from "@livespec/prompts";
import type { EffectHandler, EffectToRun } from "@livespec/store";
import { resultInputText } from "../domain/result-text.ts";
import { readRepo, type ScoutsServiceDeps } from "./deps.ts";
import { CLOSE_EFFECT, DELIVER_EFFECT } from "./effects.ts";

function surveyIdOf(effect: EffectToRun): SessionId {
  const p = effect.payload;
  const raw = typeof p === "object" && p !== null && "surveyId" in p ? p.surveyId : undefined;
  const id = typeof raw === "string" ? parseId("session", raw) : undefined;
  if (id?.ok !== true) throw new Error(`malformed payload for ${effect.kind}`);
  return id.value;
}

/**
 * Enqueues the result Input for the session that holds the dispatcher's role, also when it has
 * ended: its successor receives the unread Input. A closed subject or a missing session gets
 * nothing.
 */
async function deliver(deps: ScoutsServiceDeps, effect: EffectToRun): Promise<void> {
  const survey = await readRepo(deps).byId(surveyIdOf(effect));
  if (survey === undefined || survey.state.kind === "open") return;
  const holder = await deps.parents.holderOf(survey.dispatcher, survey.subject);
  if (holder === undefined) {
    deps.logger.info("scout result not delivered", {
      surveyId: survey.id,
      code: "no-target",
    });
    return;
  }
  await deps.inputs.enqueue({
    projectId: survey.projectId,
    sessionId: holder,
    text: resultInputText(survey, renderDataBlock),
    idempotencyKey: effect.idempotencyKey,
  });
}

/** Closes every non-closed session of the survey's task; none left is done. */
async function closeScout(deps: ScoutsServiceDeps, effect: EffectToRun): Promise<void> {
  const survey = await readRepo(deps).byId(surveyIdOf(effect));
  if (survey === undefined) return;
  const sessions = await deps.sessions.ofTask({ taskId: survey.taskId, subject: survey.subject });
  for (const session of sessions) {
    if (session.state !== "closed") await deps.sessions.close(session.id);
  }
}

export function scoutsEffectHandlers(
  deps: ScoutsServiceDeps,
): Readonly<Record<typeof DELIVER_EFFECT | typeof CLOSE_EFFECT, EffectHandler>> {
  return {
    [DELIVER_EFFECT]: (effect) => deliver(deps, effect),
    [CLOSE_EFFECT]: (effect) => closeScout(deps, effect),
  };
}
