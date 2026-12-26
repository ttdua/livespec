import type { ChatEntryView, RoutingView } from "./views.ts";

export type RoutingLine = {
  /** `→ answered`, `→ command`, `→ Shaping`, `routing…`, the waiting text, or `→` before the chip. */
  readonly text: string;
  /** Set for `attach`: the chip of the change follows `text`. */
  readonly changeId?: string;
  readonly redirected: boolean;
  /** Earlier routings, oldest first. */
  readonly tooltip: readonly string[];
  /** A routed message can be redirected; an unrouted one cannot. */
  readonly canRedirect: boolean;
};

export const ROUTING_PENDING = "routing…";
const ROUTING_WAITING = "→ waiting for your choice";

const FIXED_TEXT: Readonly<Record<Exclude<RoutingView["decision"], "attach">, string>> = {
  reply: "→ answered",
  command: "→ command",
  shape: "→ Shaping",
};

/** The routing as text; `attach` names the change by id. */
export function routingText(routing: RoutingView): string {
  return routing.decision === "attach"
    ? `→ ${routing.changeId ?? ""}`.trimEnd()
    : FIXED_TEXT[routing.decision];
}

/** The line under a user message; `waiting` while the question about it is open. */
export function routingLine(routing: ChatEntryView["routing"], waiting = false): RoutingLine {
  if (routing === undefined) {
    return { text: ROUTING_PENDING, redirected: false, tooltip: [], canRedirect: false };
  }
  const { current, history } = routing;
  const changeId = !waiting && current.decision === "attach" ? current.changeId : undefined;
  const settledText = changeId === undefined ? routingText(current) : "→";
  return {
    text: waiting ? ROUTING_WAITING : settledText,
    ...(changeId === undefined ? {} : { changeId }),
    redirected: history.length > 0,
    tooltip: history.map(routingText),
    canRedirect: true,
  };
}
