import type { ChangeId, Logger, ProjectId, SessionId } from "@livespec/contracts";
import type { Resolver } from "@livespec/di";
import type { SessionPool } from "@livespec/session-pool/server";
import type { BaseRunReports } from "@livespec/units";
import { mainSessionReaderOf, type MainSessionReader } from "./main-sessions-reader.ts";
import { LoggerToken, SessionPoolToken } from "./tokens.ts";

function warnNoSession(
  logger: Logger,
  ids: { changeId: ChangeId; projectId: ProjectId; sessionId?: SessionId },
): void {
  logger.warn("base run report skipped", { ...ids, code: "no-main-session" });
}

/**
 * The message about ended base runs as a `signal` to the change's main session, delivered in the
 * background: a warning without one, and a rejection when it could not be stored.
 */
export function baseRunReportsOf(
  mains: MainSessionReader,
  pool: () => Pick<SessionPool, "enqueue">,
  logger: Logger,
): BaseRunReports {
  return {
    send: async ({ projectId, changeId, key, text }) => {
      const sessionId = await mains.current(changeId);
      if (sessionId === undefined) {
        warnNoSession(logger, { changeId, projectId });
        return;
      }
      const queued = await pool().enqueue(
        sessionId,
        { projectId, class: "signal", text, idempotencyKey: key },
        undefined,
        { delivery: "background" },
      );
      if (queued.ok) return;
      if (queued.error.code !== "session-not-found") {
        throw new Error(`base run report not queued: ${queued.error.code}`);
      }
      warnNoSession(logger, { changeId, projectId, sessionId });
    },
  };
}

/** `baseRunReportsOf` over the bound main sessions and pool, each resolved at the send. */
export const boundBaseRunReports = (r: Resolver): BaseRunReports =>
  baseRunReportsOf(
    mainSessionReaderOf(r),
    () => r.resolve(SessionPoolToken),
    r.resolve(LoggerToken),
  );
