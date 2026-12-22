import {
  idOf,
  type AgentId,
  type LogFields,
  type Logger,
  type PhaseKind,
  type ProjectId,
  type SessionRole,
  type Span,
  type SpanAttributes,
  type Tracer,
} from "@livespec/contracts";
import { ManualClock, noopLogger, noopTracer } from "@livespec/contracts/fakes";
import type { OutboxTables } from "@livespec/store";
import { createTestStore, type TestStore } from "@livespec/store/testing";
import { InMemoryProjectDirectory, InMemorySecretSource, ScriptedProbe } from "../fakes/index.ts";
import type { McpLibrary } from "../../src/ports.ts";
import { mcpLibraryMigrations, type McpLibraryTables } from "../../src/store/index.ts";
import type { ServerDefinition } from "../../src/domain/values.ts";
import type { McpLibraryDeps } from "../../src/server/deps.ts";
import { createMcpLibrary } from "../../src/server/mcp-library.ts";

export type RecordedSpan = { name: string; attributes: Record<string, string | number | boolean> };
export type RecordedLog = { level: string; msg: string; fields?: LogFields };

export function recordingTracer(): Tracer & { spans: RecordedSpan[] } {
  const spans: RecordedSpan[] = [];
  return {
    spans,
    span<T>(name: string, fn: (span: Span) => T, attributes?: SpanAttributes): T {
      const rec: RecordedSpan = { name, attributes: { ...attributes } };
      spans.push(rec);
      return fn({
        setAttribute: (k, v) => {
          rec.attributes[k] = v;
        },
        recordError: () => {},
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

type Db = OutboxTables & McpLibraryTables;

export const p1 = idOf("project", "p1");
export const p2 = idOf("project", "p2");
export const pi: AgentId = idOf("agent", "pi");
export const codex: AgentId = idOf("agent", "codex");

export type Built = {
  readonly library: McpLibrary;
  readonly deps: McpLibraryDeps;
  readonly store: TestStore<Db>;
  readonly clock: ManualClock;
  readonly secrets: InMemorySecretSource;
  readonly probe: ScriptedProbe;
  dispose(): Promise<void>;
};

/** A library on a temp store. Pass `store` of an earlier build to rebuild on the same data. */
export async function buildLibrary(
  overrides: Partial<McpLibraryDeps> & {
    store?: TestStore<Db>;
    values?: ConstructorParameters<typeof InMemorySecretSource>[0];
  } = {},
): Promise<Built> {
  const { store: shared, values, ...depOverrides } = overrides;
  const store = shared ?? (await createTestStore<Db>({ modules: [mcpLibraryMigrations] }));
  const clock = new ManualClock(new Date("2026-12-15T10:00:00Z"));
  const secrets = new InMemorySecretSource(values ?? {});
  const probe = new ScriptedProbe();
  const deps: McpLibraryDeps = {
    db: store.db,
    secrets,
    probe,
    projects: new InMemoryProjectDirectory([p1, p2]),
    clock,
    logger: noopLogger,
    tracer: noopTracer,
    ...depOverrides,
  };
  return {
    library: createMcpLibrary(deps),
    deps,
    store,
    clock,
    secrets,
    probe,
    async dispose() {
      if (shared === undefined) await store.dispose();
    },
  };
}

export const stdioServer = (name: string, variables: readonly string[] = []): ServerDefinition => ({
  name,
  transport: { kind: "stdio", command: "/usr/bin/docs", args: [] },
  variables,
});

export const httpServer = (name: string, variables: readonly string[]): ServerDefinition => ({
  name,
  transport: {
    kind: "http",
    url: "https://docs.example.com/mcp",
    headers: { Authorization: "Bearer ${DOCS_TOKEN}" },
  },
  variables,
});

export type PlanOver = { role?: SessionRole; phaseKind?: PhaseKind; baseTools?: readonly string[] };
export const planRequest = (over: PlanOver = {}) => ({
  projectId: p1,
  agentId: pi,
  role: over.role ?? "implementer",
  ...(over.phaseKind === undefined ? {} : { phaseKind: over.phaseKind }),
  baseTools: over.baseTools ?? ["read", "bash"],
});

export const valueOf = <T>(
  r: { ok: true; value: T } | { ok: false; error: { code: string } },
): T => {
  if (!r.ok) throw new Error(`unexpected error: ${r.error.code}`);
  return r.value;
};
export type { ProjectId };
