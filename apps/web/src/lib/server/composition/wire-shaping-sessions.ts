import type { Logger, ShapingId } from "@livespec/contracts";
import { singleton, type Registry, type Resolver } from "@livespec/di";
import type { ProjectService } from "@livespec/projects";
import { errorName } from "@livespec/session-pool";
import {
  createShapingSessions,
  type ShapingSessions,
  sqliteSessionRepository,
  systemTimers,
} from "@livespec/session-pool/server";
import type { ShapingsService } from "@livespec/shapings";
import { shapingSessionSource } from "./shaping-session-request.ts";
import {
  ClockToken,
  EventBusToken,
  InputQueueToken,
  LoggerToken,
  ProjectsToken,
  SessionPoolToken,
  ShapingSessionsToken,
  ShapingsToken,
  StoreToken,
} from "./tokens.ts";
import type { AppAdapters } from "./wire.ts";

/**
 * Binds the Shaping sessions and the event subscriptions that keep them in step: activation
 * and added sources ensure a session, approval and decline close it, and a failed or exited
 * session is ensured again, which replaces it after a delay and within a budget. One that ends
 * before the pool has recovered is left to the start step, which begins then. Disposal
 * releases the subscriptions and cancels the waiting replacements. Handlers start their work
 * without awaiting it: `session.ended` is published inside the ended session's serial chain,
 * which `ensure` (replacing that session) also waits on.
 */
export function bindShapingSessions(
  registry: Registry,
  a: Pick<AppAdapters, "shapingSessionTimers">,
): Registry {
  const unsubscribers = new WeakMap<object, () => void>();
  return registry.bind(
    ShapingSessionsToken,
    singleton(
      (r) => {
        const logger = r.resolve(LoggerToken);
        const repo = sqliteSessionRepository(r.resolve(StoreToken));
        const pool = r.resolve(SessionPoolToken);
        let recovered = false;
        const noteRecovery = async (): Promise<void> => {
          await pool.recovered();
          recovered = true;
        };
        void noteRecovery();
        const sessions = createShapingSessions({
          pool,
          repo,
          queue: r.resolve(InputQueueToken),
          source: shapingSessionSource({
            shapings: r.resolve(ShapingsToken),
            projects: r.resolve(ProjectsToken),
            logger,
          }),
          logger,
          clock: r.resolve(ClockToken),
          timers: a.shapingSessionTimers ?? systemTimers,
        });
        const start = (shapingId: ShapingId, run: () => Promise<unknown>): void => {
          run().catch((error: unknown) => {
            logger.error("shaping session handler failed", { shapingId, error: errorName(error) });
          });
        };
        const bus = r.resolve(EventBusToken);
        const unsubscribe = [
          bus.subscribe("shaping.activated", ({ payload: { shapingId } }) => {
            start(shapingId, () => sessions.ensure(shapingId));
          }),
          bus.subscribe("shaping.step-recorded", ({ payload: { shapingId, step } }) => {
            if (step === "sources-added") start(shapingId, () => sessions.ensure(shapingId));
          }),
          bus.subscribe("shaping.approved", ({ payload: { shapingId } }) => {
            start(shapingId, () => sessions.close(shapingId));
          }),
          bus.subscribe("shaping.declined", ({ payload: { shapingId } }) => {
            start(shapingId, () => sessions.close(shapingId));
          }),
          bus.subscribe("session.ended", ({ payload: { sessionId, reason } }) => {
            if (!recovered || reason === "closed") return;
            const run = async (): Promise<void> => {
              const rec = await repo.find(sessionId);
              if (rec?.subject.kind !== "shaping" || rec.role !== "shaping") return;
              const shapingId = rec.subject.id;
              start(shapingId, () => sessions.ensure(shapingId));
            };
            run().catch((error: unknown) => {
              logger.error("shaping session handler failed", { error: errorName(error) });
            });
          }),
        ];
        unsubscribers.set(sessions, () => {
          for (const off of unsubscribe) off();
          sessions.dispose();
        });
        return sessions;
      },
      { dispose: (sessions) => unsubscribers.get(sessions)?.() },
    ),
  );
}

/**
 * Gives every active Shaping its session, whatever its delay, budget and failure cap say; part of
 * the start step after the pool's recovery.
 * A failing project or Shaping is logged and skipped, so the others still start.
 */
export async function startShapingSessions(r: Resolver): Promise<void> {
  await shapingSessionsStartOf(r)();
}

/**
 * `startShapingSessions` with its services resolved now, so the returned step also runs while the
 * scope is being disposed.
 */
export function shapingSessionsStartOf(r: Resolver): () => Promise<void> {
  const sessions = r.resolve(ShapingSessionsToken);
  const logger = r.resolve(LoggerToken);
  const shapings = r.resolve(ShapingsToken);
  const projectService = r.resolve(ProjectsToken);
  return () => ensureActiveShapings({ sessions, logger, shapings, projects: projectService });
}

async function ensureActiveShapings({
  sessions,
  logger,
  shapings,
  projects: projectService,
}: {
  readonly sessions: Pick<ShapingSessions, "ensure">;
  readonly logger: Logger;
  readonly shapings: Pick<ShapingsService, "listShapings">;
  readonly projects: Pick<ProjectService, "list">;
}): Promise<void> {
  let projects;
  try {
    projects = await projectService.list();
  } catch (error) {
    logger.error("shaping sessions start: projects not listed", { error: errorName(error) });
    return;
  }
  for (const project of projects) {
    let rows;
    try {
      rows = await shapings.listShapings(project.id);
    } catch (error) {
      logger.error("shaping sessions start: shapings not listed", {
        projectId: project.id,
        error: errorName(error),
      });
      continue;
    }
    for (const row of rows.filter((s) => s.state.stage === "active")) {
      try {
        await sessions.ensure(row.id, { retry: true });
      } catch (error) {
        logger.error("shaping session start failed", {
          shapingId: row.id,
          error: errorName(error),
        });
      }
    }
  }
}
