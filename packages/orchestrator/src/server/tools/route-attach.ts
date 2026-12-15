import { domainError, err, idOf, ok, type Async } from "@livespec/contracts";
import { parseTarget } from "../../domain/target.ts";
import type { ChatMessage } from "../../domain/message.ts";
import type { OrchestratorDeps } from "../deps.ts";
import { forward, type ForwardRouting } from "../forward.ts";
import type { ServiceErrorCode } from "../ports.ts";
import type { RouteOutcome } from "./route-outcome.ts";

/**
 * Forwards the message to the change `target` names. A change not started stores its routing in
 * the forwarding transaction (`record` is returned); a started one returns the routing to store,
 * with the Input it enqueued.
 */
export async function attachRouting(
  deps: OrchestratorDeps,
  message: ChatMessage,
  request: ForwardRouting,
  target: string | undefined,
): Async<RouteOutcome, ServiceErrorCode> {
  const parsed = target === undefined ? undefined : parseTarget(target);
  if (parsed?.kind !== "change") {
    return err(domainError("change-not-found", "attach needs a change target", { target }));
  }
  const changeId = idOf("change", parsed.id);
  const forwarded = await forward(deps, message, changeId, request);
  if (!forwarded.ok) return forwarded;
  if (forwarded.value.record !== undefined) return ok({ record: forwarded.value.record });
  const { inputId } = forwarded.value;
  return ok({
    routing: { decision: "attach", changeId, ...(inputId === undefined ? {} : { inputId }) },
  });
}
