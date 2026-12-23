import {
  ManualClock,
  InMemoryEventBus,
  SequentialIdGenerator,
  noopLogger,
} from "@livespec/contracts/fakes";
import type {
  IdGenerator,
  LogFields,
  Logger,
  Span,
  SpanAttributes,
  Tracer,
} from "@livespec/contracts";
import { createTestStore } from "@livespec/store/testing";
import type { OutboxTables } from "@livespec/store";
import { projectsMigrations, sqliteRepositories, type ProjectsTables } from "../../src/index.ts";
import type { OrchestratorModelGuard, WorkflowPackGuard } from "../../src/server/guard.ts";
import type { ProjectGuards } from "../../src/server/ports.ts";
import { fakeProjectUnits } from "../fakes/units.ts";
import { createAppSettingsService } from "../../src/server/app-settings-service.ts";
import { createProjectService } from "../../src/server/project-service.ts";

export type RecordedSpan = { name: string; attributes: Record<string, string | number | boolean> };
export type RecordedLog = { level: string; msg: string; fields?: LogFields };

export function recordingTracer(): Tracer & { spans: RecordedSpan[]; errors: unknown[] } {
  const spans: RecordedSpan[] = [];
  const errors: unknown[] = [];
  return {
    spans,
    errors,
    span<T>(name: string, fn: (span: Span) => T, attributes?: SpanAttributes): T {
      const rec: RecordedSpan = { name, attributes: { ...attributes } };
      spans.push(rec);
      return fn({
        setAttribute: (k, v) => {
          rec.attributes[k] = v;
        },
        recordError: (e) => {
          errors.push(e);
        },
      });
    },
  };
}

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

export const apiRepo = (name = "api") => ({
  repo: { forge: "github", host: "github.com", owner: "acme", name },
  integrationBranch: "main",
  connection: "conn-1",
  orchestratorModel: { agentId: "agent-1", modelId: "m-1" },
});

/** A migrated store, both services and recording collaborators; app settings are ensured. */
export async function setupServices(
  options: {
    ensure?: boolean;
    ids?: IdGenerator;
    packGuard?: WorkflowPackGuard;
    holders?: ProjectGuards["holders"];
    modelGuard?: OrchestratorModelGuard;
  } = {},
) {
  const store = await createTestStore<OutboxTables & ProjectsTables>({
    modules: [projectsMigrations],
  });
  const clock = new ManualClock(new Date("2026-12-08T00:00:00Z"));
  const ids = options.ids ?? new SequentialIdGenerator();
  const bus = new InMemoryEventBus();
  const logger = recordingLogger();
  const tracer = recordingTracer();
  const deps = {
    db: store.db,
    repos: sqliteRepositories,
    clock,
    ids,
    bus,
    logger,
    tracer,
    guarded: fakeProjectUnits(store.db, clock, {
      ...(options.packGuard === undefined ? {} : { pack: options.packGuard }),
      ...(options.holders === undefined ? {} : { holders: options.holders }),
    }),
    ...(options.modelGuard === undefined ? {} : { modelGuard: options.modelGuard }),
  };
  const projects = createProjectService(deps);
  const appSettings = createAppSettingsService(deps);
  if (options.ensure !== false) await appSettings.ensure("/home/u");
  return {
    store,
    clock,
    ids,
    bus,
    logger,
    tracer,
    projects,
    appSettings,
    dispose: () => store.dispose(),
  };
}
