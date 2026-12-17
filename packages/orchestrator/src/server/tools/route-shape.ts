import { domainError, err, idOf, ok, type Async } from "@livespec/contracts";
import { parseTarget } from "../../domain/target.ts";
import type { ChatMessage } from "../../domain/message.ts";
import type { OrchestratorDeps } from "../deps.ts";
import type { MessageSource, ServiceErrorCode } from "../ports.ts";
import type { RouteOutcome } from "./route-outcome.ts";

const TITLE_MAX = 120;

async function addToOpenShaping(
  deps: OrchestratorDeps,
  message: ChatMessage,
  id: string,
  source: MessageSource,
): Async<RouteOutcome, ServiceErrorCode> {
  const shapingId = idOf("shaping", id);
  const shaping = await deps.shapings.get(shapingId);
  const open =
    shaping?.projectId === message.projectId &&
    shaping.state.stage !== "approved" &&
    shaping.state.stage !== "declined";
  if (!open) return err(domainError("shaping-not-found", `shaping ${id} is not open here`));
  const added = await deps.shapings.addSources(shapingId, [source]);
  return added.ok ? ok({ routing: { decision: "shape" } }) : added;
}

/**
 * Adds the message to the open Shaping `target` names, or opens one titled `title` with `key`
 * (default `route:<projectId>:<messageId>`); a replay finds the same Shaping and adds no second source.
 */
export async function shapeRouting(
  deps: OrchestratorDeps,
  message: ChatMessage,
  target: string | undefined,
  title: string | undefined,
  key = `route:${message.projectId}:${message.id}`,
): Async<RouteOutcome, ServiceErrorCode> {
  const source: MessageSource = { kind: "message", messageId: message.id, version: "1" };
  if (target !== undefined) {
    const parsed = parseTarget(target);
    if (parsed?.kind !== "shaping") {
      return err(domainError("shaping-not-found", "shape target must be a Shaping", { target }));
    }
    return addToOpenShaping(deps, message, parsed.id, source);
  }
  if (title === undefined || title.trim() === "" || title.length > TITLE_MAX) {
    return err(domainError("invalid-routing", "shape without a target needs a title"));
  }
  const opened = await deps.shapings.open({
    projectId: message.projectId,
    title,
    sources: [source],
    key,
  });
  if (!opened.ok) return opened;
  // A replay reuses the Shaping; its source may be missing only when the first open crashed mid-way.
  const added = await deps.shapings.addSources(opened.value.id, [source]);
  return added.ok ? ok({ routing: { decision: "shape" } }) : added;
}
