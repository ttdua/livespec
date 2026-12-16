import { idOf } from "@livespec/contracts";
import * as v from "valibot";
import type { NoticeFacts } from "../domain/texts.ts";
import type { EventRoute } from "./event-routing.ts";

/** The routes worth redelivering: the ones that reach the conversation. */
export type DeliverableRoute = Exclude<EventRoute, { kind: "ignore" }>;

const notice = v.object({
  eventId: v.string(),
  type: v.string(),
  ids: v.record(v.string(), v.string()),
});

const stored = v.variant("kind", [
  v.object({ kind: v.literal("notice"), notice }),
  v.object({
    kind: v.literal("relay"),
    relay: v.object({ requestId: v.string(), text: v.string(), notice }),
    opened: v.optional(
      v.object({ requestId: v.string(), kind: v.string(), changeId: v.optional(v.string()) }),
    ),
  }),
]);

export const serializeRoute = (route: DeliverableRoute): string => JSON.stringify(route);

/** The route a row holds; `undefined` for a row this version cannot read. */
export function parseRoute(text: string): DeliverableRoute | undefined {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return undefined;
  }
  const parsed = v.safeParse(stored, raw);
  if (!parsed.success) return undefined;
  const route = parsed.output;
  if (route.kind === "notice") return route satisfies { notice: NoticeFacts } & DeliverableRoute;
  const { opened, ...rest } = route;
  if (opened === undefined) return rest;
  const { changeId, ...openedRest } = opened;
  return {
    ...rest,
    opened: {
      ...openedRest,
      ...(changeId === undefined ? {} : { changeId: idOf("change", changeId) }),
    },
  };
}
