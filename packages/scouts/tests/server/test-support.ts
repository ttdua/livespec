import type { LogFields, Logger } from "@livespec/contracts";
import {
  InMemoryEventBus,
  ManualClock,
  SequentialIdGenerator,
  noopLogger,
  noopTracer,
} from "@livespec/contracts/fakes";
import { createEffectDispatcher } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import { FakeParentSessions, FakeResultInputs, FakeScoutTaskSessions } from "../fakes/ports.ts";
import { scoutsMigrations } from "../../src/store/index.ts";
import { DISPATCHER, SCOUT, TASK, openRequest } from "../testing/builders.ts";
import type { ScoutsDb, ScoutsServiceDeps } from "../../src/server/deps.ts";
import { scoutsEffectHandlers } from "../../src/server/effect-handlers.ts";
import { createScoutsService } from "../../src/server/scouts-service.ts";

export type RecordedLog = { level: string; msg: string; fields?: LogFields };

export function recordingLogger(): Logger & { logs: RecordedLog[] } {
  const logs: RecordedLog[] = [];
  const at =
    (level: string) =>
    (msg: string, fields?: LogFields): void => {
      logs.push({ level, msg, ...(fields === undefined ? {} : { fields }) });
    };
  const logger: Logger & { logs: RecordedLog[] } = {
    ...noopLogger,
    logs,
    debug: at("debug"),
    info: at("info"),
    warn: at("warn"),
    error: at("error"),
    child: () => logger,
  };
  return logger;
}

/** A migrated store and the scouts service over in-memory ports; the scout `s-9` is idle. */
export async function setupScouts() {
  const store = await createTestStore<ScoutsDb>({ modules: [scoutsMigrations] });
  const sessions = new FakeScoutTaskSessions();
  const parents = new FakeParentSessions();
  const inputs = new FakeResultInputs();
  sessions.set(TASK, [{ id: SCOUT, state: "idle" }]);
  parents.set(DISPATCHER, { id: DISPATCHER, state: "idle" });
  const clock = new ManualClock(new Date("2026-12-25T10:00:00Z"));
  const bus = new InMemoryEventBus();
  const logger = recordingLogger();
  const deps: ScoutsServiceDeps = {
    db: store.db,
    sessions,
    parents,
    inputs,
    clock,
    ids: new SequentialIdGenerator(),
    bus,
    logger,
    tracer: noopTracer,
  };
  const service = createScoutsService(deps);
  const handlers = scoutsEffectHandlers(deps);
  const dispatcher = createEffectDispatcher({
    db: store.db,
    handlers,
    clock,
    onFailed: () => {},
    onError: (error) => {
      throw error;
    },
  });
  return {
    store,
    deps,
    service,
    handlers,
    dispatcher,
    sessions,
    parents,
    inputs,
    clock,
    bus,
    logger,
    openSurvey: (patch = {}) => service.open(openRequest(patch)),
    effects: () => store.db.selectFrom("store_effects").selectAll().orderBy("id").execute(),
    published: () => bus.published.filter((e) => e.type === "scouts.changed"),
    dispose: () => store.dispose(),
  };
}

export type Harness = Awaited<ReturnType<typeof setupScouts>>;

export function must<T>(r: { ok: true; value: T } | { ok: false; error: { code: string } }): T {
  if (!r.ok) throw new Error(`unexpected ${r.error.code}`);
  return r.value;
}
