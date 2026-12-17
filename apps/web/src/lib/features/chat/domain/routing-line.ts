import type { ChatEntryView, RoutingView } from "./views.ts";

export type RoutingLine = {
  /** `→ answered`, `→ command`, `→ Shaping`, `routing…`, or `→` before the change chip. */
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

export function routingLine(routing: ChatEntryView["routing"]): RoutingLine {
  if (routing === undefined) {
    return { text: ROUTING_PENDING, redirected: false, tooltip: [], canRedirect: false };
  }
  const { current, history } = routing;
  const changeId = current.decision === "attach" ? current.changeId : undefined;
  return {
    text: changeId === undefined ? routingText(current) : "→",
    ...(changeId === undefined ? {} : { changeId }),
    redirected: history.length > 0,
    tooltip: history.map(routingText),
    canRedirect: true,
  };
}
