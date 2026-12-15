import type { RoutingRecord } from "@livespec/inputs";

/** Either the routing is already stored (`record`) or it is `routing`, still to be stored. */
export type RouteOutcome =
  | Readonly<{ record: RoutingRecord }>
  | Readonly<{ routing: Readonly<Record<string, unknown>> }>;
