import type { MainSessions } from "@livespec/changes";
import { idOf, ok } from "@livespec/contracts";

/** Dev main sessions that open nothing: every open or replace answers a numbered fake id. */
export function createFixtureSessions(): MainSessions {
  let n = 0;
  const next = () => ok(idOf("session", `fixture-session-${++n}`));
  return {
    open: async () => next(),
    replace: async () => next(),
    interrupt: async () => ok(undefined),
    close: async () => {},
  };
}
