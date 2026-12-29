import type { MainSessions } from "@livespec/changes";
import type { Resolver } from "@livespec/di";
import { MainSessionsToken } from "./tokens.ts";

/** Who holds a change's main role. */
export type MainSessionReader = Pick<MainSessions, "current">;

/** The bound main sessions, resolved at each call so no resolution cycle forms. */
export const mainSessionReaderOf = (r: Resolver): MainSessionReader => ({
  current: (id) => r.resolve(MainSessionsToken).current(id),
});
