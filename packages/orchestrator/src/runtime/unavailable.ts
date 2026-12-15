import type { ProjectId } from "@livespec/contracts";
import { unavailableText } from "../domain/texts.ts";
import type { ChatStore } from "../ports.ts";
import type { OrchestratorService } from "../server/orchestrator-service.ts";
import {
  MODEL_UNAVAILABLE_REASONS,
  type ModelUnavailable,
  type ModelUnavailableReason,
} from "./model-source.ts";

export type UnavailableDeps = Readonly<{
  chat: ChatStore;
  service: Pick<OrchestratorService, "postOrchestratorMessage">;
}>;

const isReason = (value: unknown): value is ModelUnavailableReason =>
  MODEL_UNAVAILABLE_REASONS.some((r) => r === value);

/** The reason in `details.reason`; an unknown value reads as `no-credential`. */
export function unavailableReason(error: ModelUnavailable): ModelUnavailableReason {
  const reason = error.details?.["reason"];
  return isReason(reason) ? reason : "no-credential";
}

/** Key of the unavailable message: one per reason until the next successful wake (`k` counts them). */
export const unavailableKey = (
  projectId: ProjectId,
  reason: ModelUnavailableReason,
  wakes: number,
): string => `unavailable:${projectId}:${reason}:${wakes}`;

/** Posts the unavailable message of `reason`; repeated while no wake succeeds, it posts nothing new. */
export async function reportUnavailable(
  deps: UnavailableDeps,
  projectId: ProjectId,
  reason: ModelUnavailableReason,
): Promise<void> {
  const wakes = (await deps.chat.conversationOf(projectId))?.wakes ?? 0;
  await deps.service.postOrchestratorMessage({
    projectId,
    text: unavailableText(reason),
    key: unavailableKey(projectId, reason, wakes),
  });
}
