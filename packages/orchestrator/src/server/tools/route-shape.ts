import {
  domainError,
  err,
  idOf,
  ok,
  type Async,
  type CapabilityTag,
  type ShapingId,
} from "@livespec/contracts";
import type { Shaping } from "@livespec/shapings";
import { parseTarget } from "../../domain/target.ts";
import type { ChatMessage } from "../../domain/message.ts";
import type { OrchestratorDeps } from "../deps.ts";
import type { ForwardMode } from "../forward.ts";
import type { ServiceErrorCode } from "../ports.ts";
import { shapeSources } from "../shape-sources.ts";
import type { RouteOutcome } from "./route-outcome.ts";

const TITLE_MAX = 120;

/**
 * Where a `shape` goes: the open Shaping `target` names, or one opened with `title` and `key`
 * (default `route:<projectId>:<messageId>`). `mode` is `record` for a message without a routing.
 */
export type ShapeRoute = Readonly<{
  mode: ForwardMode;
  target?: string | undefined;
  title?: string | undefined;
  tags?: readonly CapabilityTag[] | undefined;
  /** See `shapeSources`. */
  issues?: readonly number[] | undefined;
  key?: string;
}>;

/**
 * Adds the message's sources to a Shaping. In `record` mode a Shaping that already holds the
 * message is left as it is (`undefined`) and the forge is not read.
 */
export async function addMessageSources(
  deps: OrchestratorDeps,
  message: ChatMessage,
  id: ShapingId,
  route: Pick<ShapeRoute, "mode" | "tags" | "issues">,
): Async<Shaping | undefined, ServiceErrorCode> {
  if (
    route.mode === "record" &&
    (await deps.shapings.holdsMessage(message.projectId, id, message.id))
  ) {
    return ok(undefined);
  }
  const sources = await shapeSources(deps, message, route);
  return sources.ok ? deps.shapings.addSources(id, sources.value) : sources;
}

async function addToOpenShaping(
  deps: OrchestratorDeps,
  message: ChatMessage,
  id: string,
  route: ShapeRoute,
): Async<RouteOutcome, ServiceErrorCode> {
  const shapingId = idOf("shaping", id);
  const shaping = await deps.shapings.get(shapingId);
  const open =
    shaping?.projectId === message.projectId &&
    shaping.state.stage !== "approved" &&
    shaping.state.stage !== "declined";
  if (!open) return err(domainError("shaping-not-found", `shaping ${id} is not open here`));
  const added = await addMessageSources(deps, message, shapingId, route);
  return added.ok ? ok({ routing: { decision: "shape" } }) : added;
}

/** Opens the Shaping of `key`, or reuses it, and makes it hold `sources`. */
async function openWithSources(
  deps: OrchestratorDeps,
  opening: Parameters<OrchestratorDeps["shapings"]["open"]>[0],
) {
  const opened = await deps.shapings.open(opening);
  return opened.ok ? deps.shapings.addSources(opened.value.id, opening.sources) : opened;
}

/** A replay finds the same Shaping and adds no second source. */
export async function shapeRouting(
  deps: OrchestratorDeps,
  message: ChatMessage,
  route: ShapeRoute,
): Async<RouteOutcome, ServiceErrorCode> {
  const { target, title, key = `route:${message.projectId}:${message.id}` } = route;
  if (target !== undefined) {
    const parsed = parseTarget(target);
    if (parsed?.kind !== "shaping") {
      return err(domainError("shaping-not-found", "shape target must be a Shaping", { target }));
    }
    return addToOpenShaping(deps, message, parsed.id, route);
  }
  if (title === undefined || title.trim() === "" || title.length > TITLE_MAX) {
    return err(domainError("invalid-routing", "shape without a target needs a title"));
  }
  const sources = await shapeSources(deps, message, route);
  if (!sources.ok) return sources;
  const added = await openWithSources(deps, {
    projectId: message.projectId,
    title,
    sources: sources.value,
    key,
  });
  return added.ok ? ok({ routing: { decision: "shape" } }) : added;
}
