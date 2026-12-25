import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  idOf,
  type CreateSessionRequest,
  type LogFields,
  type Logger,
  type SessionUpdate,
} from "@livespec/contracts";
import type { WorkerAgent } from "@livespec/model-pools";
import type { TracePropagator } from "@livespec/telemetry";
import { profileFor, type AgentProfile } from "../../src/domain/profiles.ts";
import * as v from "valibot";
import { fakeAcpAgentCommand, linkFakeAgent, type FakeAcpScenario } from "../testing/fake-agent.ts";
import { createAcpAgentSessions, type AcpAgentSessions } from "../../src/acp/adapter.ts";
import { nodePathResolver } from "../../src/acp/permissions.ts";
import { READ_ONLY_ROLES } from "../../src/domain/roles.ts";
import type { AgentSandbox } from "../../src/sandbox/sandbox.ts";
import { passThroughSandbox, type PassThroughSandbox } from "../fakes/agent-sandbox.ts";
import { bunSpawner } from "../../src/acp/process.ts";
import type { AgentProcess, AgentSpawner } from "../../src/acp/protocol.ts";

export const AGENT_ID = idOf("agent", "fake");

export type LogLine = { level: string; msg: string; fields: LogFields | undefined };

export function recordingLogger(lines: LogLine[]): Logger {
  const at =
    (level: string) =>
    (msg: string, fields?: LogFields): void => {
      lines.push({ level, msg, fields });
    };
  const logger: Logger = {
    debug: at("debug"),
    info: at("info"),
    warn: at("warn"),
    error: at("error"),
    child: () => logger,
  };
  return logger;
}

const recordLine = v.pipe(v.string(), v.parseJson(), v.record(v.string(), v.unknown()));

/** A request the fake agent received, with its raw params. */
export type Received = { method: string; params: unknown };

export type Rig = {
  readonly dir: string;
  readonly sessions: AcpAgentSessions;
  readonly spawned: { readonly env: Readonly<Record<string, string>>; proc: AgentProcess }[];
  readonly logs: LogLine[];
  /** The default sandbox; it records nothing when `RigOptions.sandbox` replaces it. */
  readonly sandbox: PassThroughSandbox;
  /** A read-only role gets a confinement under `dir` unless `over` names one. */
  request(id: string, over?: Partial<CreateSessionRequest>): CreateSessionRequest;
  received(method?: string): Received[];
  /** Agent processes started from here on never answer `methods`. */
  silence(...methods: string[]): Promise<void>;
  /** Ends the fake's held prompt, optionally with usage. */
  finish(usage?: Record<string, number>): void;
  /** Collects the session's updates. */
  watch(id: CreateSessionRequest["sessionId"]): SessionUpdate[];
  dispose(): Promise<void>;
};

export type RigOptions = {
  readonly command?: string;
  readonly env?: Record<string, string | undefined>;
  readonly telemetryEnv?: Record<string, string>;
  readonly propagator?: TracePropagator;
  readonly spawner?: AgentSpawner;
  /** Profile chosen for the agent row; defaults to `profileFor`. */
  readonly forAgent?: (a: WorkerAgent) => AgentProfile;
  readonly sandbox?: Pick<AgentSandbox, "wrap">;
  /** Holds the lookup of the agent row, which comes before the spawn. */
  readonly agentLookup?: Promise<void>;
};

/** Polls until `predicate` holds or about `ms` pass; never reads a clock. */
export async function until(predicate: () => boolean, ms = 10_000): Promise<boolean> {
  for (let i = 0; i < ms / 10 && !predicate(); i++) await Bun.sleep(10);
  return predicate();
}

/**
 * The ACP adapter over the fake agent run with `scenario`, in a fresh temp dir.
 * `command` overrides the agent command's name (a symlink to bun) to pick a profile.
 */
export async function rig(
  scenarioOf: Partial<FakeAcpScenario> | ((dir: string) => Partial<FakeAcpScenario>),
  o: RigOptions = {},
): Promise<Rig> {
  const dir = await realpath(await mkdtemp(join(tmpdir(), "livespec-acp-")));
  const scenario = typeof scenarioOf === "function" ? scenarioOf(dir) : scenarioOf;
  const record = join(dir, "record.jsonl");
  const control = join(dir, "control.jsonl");
  const scenarioPath = join(dir, "scenario.json");
  const configOptions = [{ id: "model", category: "model", current: "a/x", values: ["a/x"] }];
  const written = { record, control, configOptions, ...scenario };
  await writeFile(scenarioPath, JSON.stringify(written));
  const fake = fakeAcpAgentCommand(scenarioPath);
  const command = o.command === undefined ? fake.command : await linkFakeAgent(dir, o.command);
  const agent: WorkerAgent = {
    id: AGENT_ID,
    command,
    args: fake.args,
    skillDelivery: "flag",
    sessionLimit: 4,
    enabled: true,
  };
  const spawned: Rig["spawned"] = [];
  const inner = o.spawner ?? bunSpawner;
  const logs: LogLine[] = [];
  const sandbox = passThroughSandbox();
  const sessions = createAcpAgentSessions({
    sandbox: o.sandbox ?? sandbox,
    agents: async (id) => {
      await o.agentLookup;
      return id === AGENT_ID ? agent : undefined;
    },
    spawner: {
      spawn(a) {
        const proc = inner.spawn(a);
        spawned.push({ env: a.env, proc });
        return proc;
      },
    },
    // The fake runs from an absolute path, so it needs no PATH.
    env: o.env ?? {},
    telemetryEnv: o.telemetryEnv ?? {},
    propagator: o.propagator ?? { inject: () => ({}) },
    paths: nodePathResolver,
    logger: recordingLogger(logs),
    profiles: { forAgent: o.forAgent ?? ((a) => profileFor(a)) },
  });
  const received = (method?: string): Received[] => {
    if (!existsSync(record)) return [];
    const out: Received[] = [];
    for (const line of readFileSync(record, "utf8").split("\n")) {
      if (line === "") continue;
      const entry = v.parse(recordLine, line);
      const m = entry.method;
      if (typeof m === "string" && (method === undefined || m === method)) {
        out.push({ method: m, params: entry.params });
      }
    }
    return out;
  };
  return {
    dir,
    sessions,
    spawned,
    logs,
    sandbox,
    request: (id, over = {}) => ({
      ...(READ_ONLY_ROLES.includes(over.role ?? "implementer")
        ? { confinement: confinementUnder(dir) }
        : {}),
      sessionId: idOf("session", id),
      agentId: AGENT_ID,
      model: { agentId: AGENT_ID, modelId: "a/x" },
      effort: "medium",
      cwd: dir,
      role: "implementer",
      tools: [],
      skillPaths: [],
      mcpServers: [],
      ...over,
    }),
    received,
    silence: (...silentOn) => writeFile(scenarioPath, JSON.stringify({ ...written, silentOn })),
    finish: (usage) => {
      appendFileSync(
        control,
        `${JSON.stringify({ finish: usage === undefined ? {} : { usage } })}\n`,
      );
    },
    watch(id) {
      const updates: SessionUpdate[] = [];
      sessions.subscribe(id, (u) => updates.push(u));
      return updates;
    },
    async dispose() {
      await sessions.disposeAll();
      await Promise.all(spawned.map((s) => s.proc.kill()));
      await rm(dir, { recursive: true, force: true });
    },
  };
}

function confinementUnder(dir: string) {
  const scratch = join(dir, "scratch");
  return {
    lockedPaths: [dir],
    scratch,
    tmp: join(scratch, "tmp"),
    writablePaths: [],
    writableFiles: [],
  };
}

/** The session/prompt text blocks the fake received, one array per prompt. */
export function promptTexts(r: Rig, method = "session/prompt"): string[][] {
  const block = v.object({ type: v.literal("text"), text: v.string() });
  const params = v.object({ prompt: v.array(block) });
  return r.received(method).map((x) => v.parse(params, x.params).prompt.map((b) => b.text));
}
