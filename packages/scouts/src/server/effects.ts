import type { SessionId } from "@livespec/contracts";
import type { NewEffect } from "@livespec/store";

export const DELIVER_EFFECT = "scouts.deliver-result";
export const CLOSE_EFFECT = "scouts.close-scout";

export const deliverEffect = (surveyId: SessionId): NewEffect => ({
  kind: DELIVER_EFFECT,
  idempotencyKey: `scout-result:${surveyId}`,
  payload: { surveyId },
});

export const closeEffect = (surveyId: SessionId): NewEffect => ({
  kind: CLOSE_EFFECT,
  idempotencyKey: `scout-close:${surveyId}`,
  payload: { surveyId },
});
