import type { EventOf, InputStateChange, SessionId } from "@livespec/contracts";
import type { InputRef } from "../domain/values.ts";
import type { InputsDeps } from "./deps.ts";

/** The `input.state-changed` event for `ref` entering `state` on `sessionId`. */
export const inputStateChanged = (
  deps: Pick<InputsDeps, "ids" | "clock">,
  ref: InputRef,
  sessionId: SessionId,
  state: InputStateChange,
): EventOf<"input.state-changed"> => ({
  id: deps.ids.next("event"),
  type: "input.state-changed",
  occurredAt: deps.clock.now(),
  projectId: ref.projectId,
  payload: { inputId: ref.id, sessionId, state },
});
