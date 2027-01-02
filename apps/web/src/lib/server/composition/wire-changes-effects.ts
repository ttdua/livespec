import {
  CHANGE_MESSAGE_EFFECT,
  changeEffectHandlers,
  type ChangesServiceDeps,
} from "@livespec/changes";
import type { Resolver } from "@livespec/di";
import type { EffectHandlerContribution } from "./wire-effects.ts";

/**
 * The handler of the messages that wake main agents; the changes deps are built when an effect
 * runs, so the dispatcher (bound before the services) forms no resolution cycle.
 */
export const changesEffectContribution = (
  changesDepsOf: (r: Resolver) => ChangesServiceDeps,
): EffectHandlerContribution => ({
  module: "changes",
  handlers: (r) => ({
    [CHANGE_MESSAGE_EFFECT]: (effect) =>
      changeEffectHandlers(changesDepsOf(r))[CHANGE_MESSAGE_EFFECT](effect),
  }),
});
