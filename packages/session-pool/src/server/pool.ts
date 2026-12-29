import { errorName } from "../error-name.ts";
import type { PoolCore } from "./context.ts";
import type { SessionPool, SessionPoolDeps } from "./deps.ts";
import { scheduleDelivery } from "./delivery.ts";
import { enqueueInput } from "./enqueue.ts";
import { subscribeChangeEvents } from "./change-events.ts";
import { createActivityPublisher, createSessionEvents } from "./events.ts";
import { createLaunchDecisions } from "./launch-decisions.ts";
import { serveLaunch } from "./launch.ts";
import { subscribeLaunchTriggers } from "./launch-triggers.ts";
import { interruptSession } from "./interrupt.ts";
import { stopSession } from "./lifecycle.ts";
import { createLiveSessions } from "./live-sessions.ts";
import { openSession } from "./open.ts";
import { setFixRoundEffort } from "./fix-round-effort.ts";
import { createPoolListeners } from "./pool-listeners.ts";
import { isQuiet } from "./quiet.ts";
import { reattachSession, restSession } from "./resting.ts";
import { closeOpening } from "./opening.ts";
import { subscribeQueuedInputs } from "./queued-events.ts";
import {
  listSessions,
  readActivity,
  readActivityDetail,
  readLatestActivity,
  readSession,
} from "./reads.ts";
import { recoverSessions } from "./recovery.ts";
import { createRemovals } from "./removals.ts";
import { replaceSession } from "./replace.ts";
import { createScheduler } from "./scheduler.ts";
import { createKeyedSerial, createSessionSerial } from "./serial.ts";
import { tracedCommand } from "./traced.ts";
import { slotOrderOf } from "./slot-order.ts";
import { serveWake } from "./wake.ts";

function createCore(deps: SessionPoolDeps): PoolCore {
  const core: PoolCore = {
    deps,
    live: createLiveSessions(),
    serial: createSessionSerial(),
    interrupts: createSessionSerial(),
    stops: new Set(),
    replacements: createKeyedSerial(),
    gathers: new Set(),
    scheduler: createScheduler(
      deps.clock,
      deps.logger,
      () => ({
        wake: (s) => serveWake(core, s),
        launch: (s) => serveLaunch(core, s),
      }),
      (s, kind) => slotOrderOf(deps.repo, s, kind, deps.clock.now()),
    ),
    decisions: createLaunchDecisions(),
    activity: createActivityPublisher(deps),
    events: createSessionEvents(deps),
    listeners: createPoolListeners(deps.logger),
    flags: { disposed: false },
    stopping: new Set(),
    opening: new Set(),
    launched: new Set(),
    removals: createRemovals(deps.logger),
    kick() {
      if (core.flags.disposed) return;
      core.scheduler.run().catch((error: unknown) => {
        deps.logger.warn("session scheduling failed", { error: errorName(error) });
      });
    },
    deliverSoon: (s) => void scheduleDelivery(core, s),
  };
  return core;
}

/** Resolves once no chain, scheduler run or gather is left, those they start in turn included. */
async function drain(core: PoolCore): Promise<void> {
  do {
    await core.serial.idle();
    await core.scheduler.idle();
    await Promise.all(core.gathers);
  } while (core.serial.busy() || core.gathers.size > 0);
}

/** The facade: composes the units; holds no state of its own. */
export function createSessionPool(deps: SessionPoolDeps): SessionPool {
  const core = createCore(deps);
  deps.origin.onSet(() => core.kick());
  const subscriptions = [
    subscribeChangeEvents(core),
    subscribeQueuedInputs(core),
    subscribeLaunchTriggers(core),
  ];
  const firstRecovery = Promise.withResolvers<void>();
  return {
    open: (r) =>
      tracedCommand(
        deps.tracer,
        "open",
        { "session.role": r.role, "project.id": r.projectId },
        (span) =>
          openSession(core, r).then((result) => {
            if (result.ok) span.setAttribute("session.id", result.value);
            return result;
          }),
      ),
    enqueue: (s, input, trigger, options) =>
      tracedCommand(
        deps.tracer,
        "enqueue",
        { "session.id": s, "input.class": input.class, "trigger.set": trigger !== undefined },
        () => enqueueInput(core, s, input, trigger, options),
      ),
    interrupt: (s) =>
      tracedCommand(deps.tracer, "interrupt", { "session.id": s }, () => interruptSession(core, s)),
    close: (s) =>
      tracedCommand(deps.tracer, "close", { "session.id": s }, () => stopSession(core, s)),
    replace: (s, o) =>
      tracedCommand(deps.tracer, "replace", { "session.id": s }, () =>
        replaceSession(core, s, o?.inheritWait === true),
      ),
    listSessions: (q) => listSessions(deps.repo, q),
    session: (s) => readSession(deps.repo, s),
    activity: (s, q) => readActivity(deps.repo, s, q),
    latestActivity: (s, q) => readLatestActivity(deps.repo, s, q),
    activityDetail: (s, seq) => readActivityDetail(deps.repo, s, seq),
    recover: (origin) => recoverSessions(core, origin).finally(() => firstRecovery.resolve()),
    recovered: () => firstRecovery.promise,
    rest: (s) =>
      tracedCommand(deps.tracer, "rest", { "session.id": s }, () => restSession(core, s)),
    reattach: (s) =>
      tracedCommand(deps.tracer, "reattach", { "session.id": s }, () => reattachSession(core, s)),
    setFixRoundEffort: (s, fixRound) =>
      tracedCommand(
        deps.tracer,
        "fix-round-effort",
        { "session.id": s, "fix.round": fixRound },
        () => setFixRoundEffort(core, s, fixRound),
      ),
    onTurnEnded: (f) => core.listeners.onTurnEnded(f),
    onLaunchBlocked: (f) => core.listeners.onLaunchBlocked(f),
    isQuiet: (s) => isQuiet(core, s),
    async dispose() {
      core.flags.disposed = true;
      for (const unsubscribe of subscriptions) unsubscribe();
      core.activity.dispose();
      core.scheduler.clear();
      try {
        await Promise.all([...core.opening].map((s) => closeOpening(core, s)));
        await core.interrupts.idle();
        // After the interrupts, which start them; before the chains, which they add work to.
        await Promise.all(core.stops);
        await core.replacements.idle();
        await drain(core);
        await core.removals.idle();
      } finally {
        // Only now: a row still being written needs its session's secrets.
        for (const id of core.live.ids()) core.live.untrack(id);
      }
    },
  };
}
