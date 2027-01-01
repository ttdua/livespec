import type { Resolver } from "@livespec/di";
import type { SessionPool } from "@livespec/session-pool/server";
import type { BaseRunReports } from "@livespec/units";
import { mainSessionReaderOf, type MainSessionReader } from "./main-sessions-reader.ts";
import { SessionPoolToken } from "./tokens.ts";

/**
 * The message about ended base runs as a `signal` to the change's main session, delivered in the
 * background: nothing without one, and a rejection when it could not be stored.
 */
export function baseRunReportsOf(
  mains: MainSessionReader,
  pool: () => Pick<SessionPool, "enqueue">,
): BaseRunReports {
  return {
    send: async ({ projectId, changeId, key, text }) => {
      const sessionId = await mains.current(changeId);
      if (sessionId === undefined) return;
      const queued = await pool().enqueue(
        sessionId,
        { projectId, class: "signal", text, idempotencyKey: key },
        undefined,
        { delivery: "background" },
      );
      if (!queued.ok && queued.error.code !== "session-not-found") {
        throw new Error(`base run report not queued: ${queued.error.code}`);
      }
    },
  };
}

/** `baseRunReportsOf` over the bound main sessions and pool, each resolved at the send. */
export const boundBaseRunReports = (r: Resolver): BaseRunReports =>
  baseRunReportsOf(mainSessionReaderOf(r), () => r.resolve(SessionPoolToken));
