import { afterEach, describe, expect, test } from "bun:test";
import { idOf, type SessionUpdate } from "@livespec/contracts";
import * as v from "valibot";
import { profileFor } from "../../src/domain/profiles.ts";
import { spawnConfined } from "../../src/acp/confined-spawn.ts";
import { bunSpawner } from "../../src/acp/process.ts";
import type { AgentProcess, AgentSpawner } from "../../src/acp/protocol.ts";
import { recordingLogger, rig, until, type LogLine, type Rig } from "./test-support.ts";
import { SandboxRefusal } from "../../src/sandbox/refusal.ts";
import { passThroughSandbox } from "../fakes/agent-sandbox.ts";
import { NO_SANDBOX_ACCESS } from "../../src/domain/sandbox-access.ts";

const rigs: Rig[] = [];
afterEach(async () => {
  await Promise.all(rigs.splice(0).map((r) => r.dispose()));
});
async function open(...a: Parameters<typeof rig>): Promise<Rig> {
  const r = await rig(...a);
  rigs.push(r);
  return r;
}

const MODEL_OPTIONS = [
  { id: "model", category: "model", current: "a/x", values: ["a/x", "a/y"] },
  {
    id: "thinkingLevel",
    category: "thought_level",
    current: "medium",
    values: ["low", "medium", "high"],
  },
];

const warnings = (updates: readonly SessionUpdate[]) =>
  updates.flatMap((u) => (u.kind === "warning" ? [u.message] : []));

describe("ACP adapter: creation", () => {
  test("Client advertises nothing interactive", async () => {
    const r = await open({ configOptions: MODEL_OPTIONS });
    const created = await r.sessions.create(r.request("s1"));
    expect(created.ok).toBe(true);
    const [init] = r.received("initialize");
    expect(init?.params).toEqual({ protocolVersion: 1, clientCapabilities: {} });
  });

  test("Daemon variables do not reach the agent", async () => {
    const r = await open(
      { configOptions: MODEL_OPTIONS },
      {
        env: { PATH: "/usr/bin:/bin", LIVESPEC_TELEMETRY_DSN: "https://k@dsn/1" },
        telemetryEnv: { PI_ACP_SENTRY_DSN: "https://k@dsn/1" },
      },
    );
    await r.sessions.create(r.request("s1"));
    const env = r.spawned[0]?.env ?? {};
    expect(env.PATH).toBe("/usr/bin:/bin");
    expect(env.PI_ACP_SENTRY_DSN).toBe("https://k@dsn/1");
    expect(Object.keys(env).filter((k) => k.startsWith("LIVESPEC_"))).toEqual([]);
  });

  test("the agent process runs in the session's working directory", async () => {
    const r = await open({ configOptions: MODEL_OPTIONS });
    await r.sessions.create(r.request("s1"));
    const [created] = r.received("session/new");
    expect(created?.params).toMatchObject({ cwd: r.dir });
  });

  test("pi session metadata", async () => {
    const r = await open({ configOptions: MODEL_OPTIONS }, { command: "pi-acp" });
    await r.sessions.create(
      r.request("s1", { excludeTools: ["write"], skillPaths: ["/s/a"], tools: ["read"] }),
    );
    const [created] = r.received("session/new");
    expect(created?.params).toMatchObject({
      _meta: { piAcp: { excludeTools: ["write"], skills: ["/s/a"] } },
    });
    const json = JSON.stringify(created?.params);
    expect(json).not.toContain('"tools"');
  });

  test("a default agent gets no metadata", async () => {
    const r = await open({ configOptions: MODEL_OPTIONS });
    await r.sessions.create(r.request("s1", { excludeTools: ["write"], skillPaths: ["/s/a"] }));
    const [created] = r.received("session/new");
    expect(JSON.stringify(created?.params)).not.toContain("_meta");
  });

  test("an agent reporting another name than its profile adds a warning", async () => {
    const r = await open(
      { configOptions: MODEL_OPTIONS, agentInfo: { name: "Antigravity ACP Server" } },
      { command: "opencode" },
    );
    await r.sessions.create(r.request("s1"));
    const updates = r.watch(idOf("session", "s1"));
    expect(warnings(updates).join()).toContain("opencode");
    expect(warnings(updates).join()).toContain("Antigravity ACP Server");
  });

  test("an agent reporting its profile's name adds no warning", async () => {
    const r = await open(
      { configOptions: MODEL_OPTIONS, agentInfo: { name: "OpenCode" } },
      { command: "opencode" },
    );
    await r.sessions.create(r.request("s1"));
    expect(warnings(r.watch(idOf("session", "s1")))).toEqual([]);
  });

  test("Model and effort are selected by category", async () => {
    const r = await open({ configOptions: MODEL_OPTIONS });
    const created = await r.sessions.create(
      r.request("s1", {
        model: { agentId: idOf("agent", "fake"), modelId: "a/y" },
        effort: "high",
      }),
    );
    expect(created.ok).toBe(true);
    expect(r.received("session/set_config_option").map((x) => x.params)).toEqual([
      { sessionId: "agent-session-1", configId: "model", value: "a/y" },
      { sessionId: "agent-session-1", configId: "thinkingLevel", value: "high" },
    ]);
  });

  test("current model and effort send nothing", async () => {
    const r = await open({ configOptions: MODEL_OPTIONS });
    await r.sessions.create(r.request("s1"));
    expect(r.received("session/set_config_option")).toEqual([]);
  });

  test("effort without a matching value keeps the agent's current level and adds a warning", async () => {
    const r = await open({ configOptions: MODEL_OPTIONS });
    const created = await r.sessions.create(r.request("s1", { effort: "xhigh" }));
    expect(created.ok).toBe(true);
    expect(r.received("session/set_config_option")).toEqual([]);
    const updates = r.watch(idOf("session", "s1"));
    expect(warnings(updates).some((w) => w.includes("xhigh") && w.includes("medium"))).toBe(true);
  });

  test("an agent without a thought_level option keeps its own level", async () => {
    const r = await open({ configOptions: MODEL_OPTIONS.slice(0, 1) });
    const created = await r.sessions.create(r.request("s1", { effort: "high" }));
    expect(created.ok).toBe(true);
    expect(r.received("session/set_config_option")).toEqual([]);
    expect(warnings(r.watch(idOf("session", "s1")))).toEqual([]);
  });

  test("Unknown model fails creation", async () => {
    const r = await open({ configOptions: MODEL_OPTIONS });
    const created = await r.sessions.create(
      r.request("s1", { model: { agentId: idOf("agent", "fake"), modelId: "b/z" } }),
    );
    expect(!created.ok && created.error.code).toBe("failed");
    const exited = await r.spawned[0]?.proc.exited;
    expect(exited).not.toBeUndefined();
    const state = await r.sessions.state(idOf("session", "s1"));
    expect(!state.ok && state.error.code).toBe("not-found");
  });

  test("an agent that cannot start fails creation with unavailable", async () => {
    const r = await open(
      {},
      {
        spawner: {
          spawn: () => {
            throw new Error("ENOENT");
          },
        },
      },
    );
    const created = await r.sessions.create(r.request("s1"));
    expect(!created.ok && created.error.code).toBe("unavailable");
  });

  test("an agent exiting during initialize fails creation", async () => {
    const r = await open({ exitDuring: "initialize" });
    const created = await r.sessions.create(r.request("s1"));
    expect(!created.ok && created.error.code).toBe("failed");
  });

  test("Agent without HTTP support", async () => {
    const r = await open({ configOptions: MODEL_OPTIONS });
    const created = await r.sessions.create(
      r.request("s1", {
        mcpServers: [
          { transport: "stdio", name: "docs", command: "docs-mcp", args: [], env: { T: "s3cret" } },
          {
            transport: "http",
            name: "sentry",
            url: "https://mcp.sentry.dev/mcp",
            headers: { Authorization: "Bearer h3ader" },
          },
        ],
      }),
    );
    expect(created.ok).toBe(true);
    const [newSession] = r.received("session/new");
    const servers = v.parse(
      v.object({ mcpServers: v.array(v.object({ name: v.string() })) }),
      newSession?.params,
    ).mcpServers;
    expect(servers.map((s) => s.name)).toEqual(["docs"]);
    const ws = warnings(r.watch(idOf("session", "s1")));
    expect(ws).toHaveLength(1);
    expect(ws[0]).toContain("sentry");
    expect(ws[0]).not.toContain("h3ader");
  });

  test("a pig-acp agent without HTTP support receives only stdio servers", async () => {
    const r = await open(
      { configOptions: MODEL_OPTIONS, capabilities: { mcpHttp: false } },
      { command: "pig-acp" },
    );
    await r.sessions.create(
      r.request("s1", {
        mcpServers: [
          { transport: "stdio", name: "docs", command: "docs-mcp", args: [], env: {} },
          { transport: "http", name: "livespec", url: "http://127.0.0.1/mcp" },
        ],
      }),
    );
    const [newSession] = r.received("session/new");
    const servers = v.parse(
      v.object({ mcpServers: v.array(v.object({ name: v.string() })) }),
      newSession?.params,
    ).mcpServers;
    expect(servers.map((x) => x.name)).toEqual(["docs"]);
    const ws = warnings(r.watch(idOf("session", "s1")));
    expect(ws).toHaveLength(1);
    expect(ws[0]).toContain("livespec");
  });

  test("an HTTP-capable agent receives HTTP servers", async () => {
    const r = await open({ configOptions: MODEL_OPTIONS, capabilities: { mcpHttp: true } });
    await r.sessions.create(
      r.request("s1", {
        mcpServers: [{ transport: "http", name: "livespec", url: "http://127.0.0.1/mcp" }],
      }),
    );
    const [newSession] = r.received("session/new");
    expect(newSession?.params).toMatchObject({
      mcpServers: [{ type: "http", name: "livespec", url: "http://127.0.0.1/mcp", headers: [] }],
    });
  });

  test("Secrets stay out of logs when setup fails", async () => {
    const r = await open({ configOptions: MODEL_OPTIONS, capabilities: { mcpHttp: true } });
    await r.sessions.create(
      r.request("s1", {
        model: { agentId: idOf("agent", "fake"), modelId: "b/z" },
        mcpServers: [
          { transport: "stdio", name: "docs", command: "d", args: [], env: { TOKEN: "s3cret" } },
          { transport: "http", name: "api", url: "http://a", headers: { H: "h3ader" } },
        ],
      }),
    );
    const text = JSON.stringify(r.logs);
    expect(text).toContain("docs");
    expect(text).not.toContain("s3cret");
    expect(text).not.toContain("h3ader");
  });

  test("an unknown agent fails creation with unavailable", async () => {
    const r = await open({ configOptions: MODEL_OPTIONS });
    const created = await r.sessions.create({
      ...r.request("s1"),
      agentId: idOf("agent", "missing"),
    });
    expect(!created.ok && created.error.code).toBe("unavailable");
  });

  test("setEffort changes the thought level", async () => {
    const r = await open({ configOptions: MODEL_OPTIONS });
    await r.sessions.create(r.request("s1"));
    const set = await r.sessions.setEffort(idOf("session", "s1"), "high");
    expect(set.ok).toBe(true);
    expect(r.received("session/set_config_option").map((x) => x.params)).toEqual([
      { sessionId: "agent-session-1", configId: "thinkingLevel", value: "high" },
    ]);
  });

  test("close kills the agent process", async () => {
    const r = await open({ configOptions: MODEL_OPTIONS, capabilities: { close: true } });
    await r.sessions.create(r.request("s1"));
    const updates = r.watch(idOf("session", "s1"));
    await r.sessions.close(idOf("session", "s1"));
    expect(r.received("session/close")).toHaveLength(1);
    expect(await until(() => updates.some((u) => u.kind === "exited"))).toBe(true);
  });
});

/** A spawner whose process handle is replaced by `wrap`; records the wrapped `exited` promises. */
function wrappedSpawner(wrap: (p: AgentProcess) => AgentProcess) {
  const exits: Promise<number | null>[] = [];
  return {
    exits,
    spawner: {
      spawn: (a: Parameters<AgentSpawner["spawn"]>[0]) => {
        const proc = wrap(bunSpawner.spawn(a));
        exits.push(proc.exited);
        return proc;
      },
    },
  };
}

describe("ACP adapter: lifecycle hardening", () => {
  test("a concurrent second create of one session fails while the first is opening", async () => {
    const r = await open({ configOptions: MODEL_OPTIONS });
    const results = await Promise.all([
      r.sessions.create(r.request("s1")),
      r.sessions.create(r.request("s1")),
    ]);
    expect(results.filter((x) => x.ok)).toHaveLength(1);
    expect(r.spawned).toHaveLength(1);
  });

  test("setup that throws after spawn kills the process and returns failed", async () => {
    const { spawner, exits } = wrappedSpawner((p) => ({
      ...p,
      get stdin(): WritableStream<Uint8Array> {
        throw new Error("no stdin");
      },
    }));
    const r = await open({}, { spawner });
    const created = await r.sessions.create(r.request("s1"));
    expect(!created.ok && created.error.code).toBe("failed");
    expect(await Promise.race([exits[0], Bun.sleep(2000).then(() => "alive")])).not.toBe("alive");
  });

  test("create returns an error, never throws, when stopping the failed process throws", async () => {
    const { spawner } = wrappedSpawner((p) => {
      let kills = 0;
      return {
        ...p,
        get stdin(): WritableStream<Uint8Array> {
          throw new Error("no stdin");
        },
        // Fails once, during the failed setup; the rig's own dispose kills for real.
        kill: () => (kills++ === 0 ? Promise.reject(new Error("kill failed")) : p.kill()),
      };
    });
    const r = await open({}, { spawner });
    const created = await r.sessions.create(r.request("s1"));
    expect(created.ok).toBe(false);
  });

  test("disposeAll emits no exited or turn-ended to subscribers", async () => {
    const r = await open({ turns: [{ hold: true }] });
    const s1 = idOf("session", "s1");
    await r.sessions.create(r.request("s1"));
    const updates = r.watch(s1);
    await r.sessions.deliver(s1, { inputId: idOf("input", "i1"), text: "a" });
    const before = updates.length;
    await r.sessions.disposeAll();
    await Bun.sleep(100);
    const late = updates
      .slice(before)
      .filter((u) => u.kind === "exited" || u.kind === "turn-ended");
    expect(late).toEqual([]);
  });
});

/** A session whose agent has received `method` and never answers it. */
async function silentStart(method: "session/new" | "session/resume") {
  const r = await open({
    configOptions: MODEL_OPTIONS,
    capabilities: { resume: true },
    silentOn: [method],
  });
  const request = r.request("s1");
  const pending =
    method === "session/new"
      ? r.sessions.create(request)
      : r.sessions.resume({ ...request, agentSessionId: "stored-1" });
  expect(await until(() => r.received(method).length === 1)).toBe(true);
  return { r, id: request.sessionId, pending };
}

describe.each(["session/new", "session/resume"] as const)(
  "ACP adapter: ending a start silent on %s",
  (method) => {
    test("close ends the process and the start fails", async () => {
      const { r, id, pending } = await silentStart(method);
      expect(await r.sessions.close(id)).toEqual({ ok: true, value: undefined });
      const started = await pending;
      expect(!started.ok && started.error.code).toBe("closed");
      await r.spawned[0]?.proc.exited;
      expect(r.logs.filter((l) => l.level === "warn")).toEqual([]);
    });

    test("disposeAll ends the process and the start fails", async () => {
      const { r, pending } = await silentStart(method);
      await r.sessions.disposeAll();
      const started = await pending;
      expect(!started.ok && started.error.code).toBe("closed");
      await r.spawned[0]?.proc.exited;
    });

    test("the closed session can be started again", async () => {
      const { r, id, pending } = await silentStart(method);
      await r.silence();
      await r.sessions.close(id);
      expect((await r.sessions.create(r.request("s1"))).ok).toBe(true);
      await pending;
      expect(await r.sessions.state(id)).toEqual({ ok: true, value: "idle" });
    });
  },
);

describe("ACP adapter: ending a start before its process exists", () => {
  async function unspawned() {
    const lookup = Promise.withResolvers<void>();
    const r = await open({ configOptions: MODEL_OPTIONS }, { agentLookup: lookup.promise });
    return { r, creating: r.sessions.create(r.request("s1")), release: lookup.resolve };
  }

  test("close prevents the spawn", async () => {
    const { r, creating, release } = await unspawned();
    expect((await r.sessions.close(idOf("session", "s1"))).ok).toBe(true);
    release();
    const created = await creating;
    expect(!created.ok && created.error.code).toBe("closed");
    expect(r.spawned).toEqual([]);
  });

  test("disposeAll prevents the spawn", async () => {
    const { r, creating, release } = await unspawned();
    await r.sessions.disposeAll();
    release();
    const created = await creating;
    expect(!created.ok && created.error.code).toBe("closed");
    expect(r.spawned).toEqual([]);
  });

  test("a lookup that fails after a close answers closed and logs no error", async () => {
    const lookup = Promise.withResolvers<void>();
    const r = await open({ configOptions: MODEL_OPTIONS }, { agentLookup: lookup.promise });
    const creating = r.sessions.create(r.request("s1"));
    await r.sessions.close(idOf("session", "s1"));
    lookup.reject(new Error("lookup failed"));
    const created = await creating;
    expect(!created.ok && created.error.code).toBe("closed");
    expect(r.logs.filter((l) => l.level === "error")).toEqual([]);
  });
});

describe("setup failure logging", () => {
  test("a setup failure logs its code, never the message", async () => {
    const r = await open({ configOptions: MODEL_OPTIONS });
    const created = await r.sessions.create(
      r.request("s1", { model: { agentId: idOf("agent", "fake"), modelId: "b/unlisted" } }),
    );
    expect(!created.ok && created.error.message).toContain("b/unlisted");
    const text = JSON.stringify(r.logs);
    expect(text).toContain('"code":"failed"');
    expect(text).not.toContain("b/unlisted");
  });
});

const CLAUDE_MODES = { current: "auto", available: ["default", "auto", "bypassPermissions"] };
const ids = { s1: idOf("session", "s1") };

describe("ACP adapter: session mode", () => {
  test("Claude runs without asking", async () => {
    const r = await open(
      { configOptions: MODEL_OPTIONS, modes: CLAUDE_MODES },
      { command: "claude-agent-acp" },
    );
    const created = await r.sessions.create(r.request("s1", { effort: "high" }));
    expect(created.ok).toBe(true);
    const order = r
      .received()
      .map((x) => x.method)
      .filter((m) => m === "session/set_mode" || m === "session/set_config_option");
    expect(order[0]).toBe("session/set_mode");
    expect(order.length).toBeGreaterThan(1);
    expect(r.received("session/set_mode")[0]?.params).toMatchObject({
      modeId: "bypassPermissions",
    });
  });

  test("mode equal sends nothing", async () => {
    const r = await open(
      {
        configOptions: MODEL_OPTIONS,
        modes: { current: "bypassPermissions", available: CLAUDE_MODES.available },
      },
      { command: "claude-agent-acp" },
    );
    await r.sessions.create(r.request("s1"));
    expect(r.received("session/set_mode")).toEqual([]);
  });

  test("Mode not offered", async () => {
    const r = await open(
      { configOptions: MODEL_OPTIONS, modes: { current: "default", available: ["default"] } },
      { command: "claude-agent-acp" },
    );
    const created = await r.sessions.create(r.request("s1"));
    expect(created.ok).toBe(true);
    expect(r.received("session/set_mode")).toEqual([]);
    expect(warnings(r.watch(ids.s1)).join()).toContain("bypassPermissions");
  });

  test("an answer without modes warns", async () => {
    const r = await open({ configOptions: MODEL_OPTIONS }, { command: "claude-agent-acp" });
    const created = await r.sessions.create(r.request("s1"));
    expect(created.ok).toBe(true);
    expect(warnings(r.watch(ids.s1)).join()).toContain("bypassPermissions");
  });

  test("set_mode error keeps the session", async () => {
    const r = await open(
      { configOptions: MODEL_OPTIONS, modes: CLAUDE_MODES, setModeError: true },
      { command: "claude-agent-acp" },
    );
    const created = await r.sessions.create(r.request("s1"));
    expect(created.ok).toBe(true);
    expect(warnings(r.watch(ids.s1)).join()).toContain("bypassPermissions");
  });

  test("a profile without a mode never sets one", async () => {
    const r = await open({ configOptions: MODEL_OPTIONS, modes: CLAUDE_MODES });
    await r.sessions.create(r.request("s1"));
    expect(r.received("session/set_mode")).toEqual([]);
  });

  test("an exit while setting the mode fails the session", async () => {
    const r = await open(
      { configOptions: MODEL_OPTIONS, modes: CLAUDE_MODES, exitDuring: "session/set_mode" },
      { command: "claude-agent-acp" },
    );
    const created = await r.sessions.create(r.request("s1"));
    expect(created.ok).toBe(false);
  });
});

describe("ACP adapter: profiles", () => {
  test("Pool and adapter agree", async () => {
    const seen: string[] = [];
    const r = await open(
      { configOptions: MODEL_OPTIONS },
      {
        forAgent: (a) => {
          seen.push(a.id);
          return profileFor({ command: "pi-acp", args: [] });
        },
      },
    );
    await r.sessions.create(r.request("s1", { excludeTools: ["write"] }));
    expect(seen).toEqual(["fake"]);
    expect(r.received("session/new")[0]?.params).toMatchObject({
      _meta: { piAcp: { excludeTools: ["write"] } },
    });
  });

  test("Profile variables override the daemon's", async () => {
    const daemon = '{"x":1}';
    const r = await open(
      { configOptions: MODEL_OPTIONS },
      { command: "opencode", env: { OPENCODE_CONFIG_CONTENT: daemon } },
    );
    await r.sessions.create(r.request("s1", { role: "reviewer" }));
    const own = '{"permission":{"edit":"ask"}}';
    expect(r.spawned[0]?.env.OPENCODE_CONFIG_CONTENT).toBe(own);
    const debug = r.logs.filter((l) => l.level === "debug");
    expect(debug.map((l) => l.fields)).toContainEqual({ variable: "OPENCODE_CONFIG_CONTENT" });
    const all = JSON.stringify(r.logs);
    expect(all).not.toContain(daemon);
    expect(all).not.toContain("permission");
  });

  test("opencode implementer keeps its defaults", async () => {
    const r = await open({ configOptions: MODEL_OPTIONS }, { command: "opencode" });
    await r.sessions.create(r.request("s1"));
    expect(r.spawned[0]?.env.OPENCODE_CONFIG_CONTENT).toBeUndefined();
  });

  test("pi reviewer excludes write tools", async () => {
    const r = await open({ configOptions: MODEL_OPTIONS }, { command: "pi-acp" });
    await r.sessions.create(r.request("s1", { role: "reviewer", excludeTools: ["edit", "write"] }));
    expect(r.received("session/new")[0]?.params).toMatchObject({
      _meta: { piAcp: { excludeTools: ["edit", "write"] } },
    });
  });

  test("pig reviewer excludes write tools", async () => {
    const r = await open(
      { configOptions: MODEL_OPTIONS },
      {
        command: "pi-acp",
        forAgent: () => profileFor({ command: "pi-acp", args: ["--runtime", "pig"] }),
      },
    );
    await r.sessions.create(r.request("s1", { role: "reviewer", excludeTools: ["edit", "write"] }));
    expect(r.received("session/new")[0]?.params).toMatchObject({
      _meta: { piAcp: { excludeTools: ["edit", "write"] } },
    });
  });

  test("Claude reviewer has no edit tools", async () => {
    const r = await open({ configOptions: MODEL_OPTIONS }, { command: "claude-agent-acp" });
    await r.sessions.create(r.request("s1", { role: "reviewer", excludeTools: ["edit", "write"] }));
    expect(r.received("session/new")[0]?.params).toMatchObject({
      _meta: {
        claudeCode: {
          options: { disallowedTools: ["Edit", "MultiEdit", "NotebookEdit", "Write"] },
        },
      },
    });
  });

  test("Claude implementer has every tool", async () => {
    const r = await open({ configOptions: MODEL_OPTIONS }, { command: "claude-agent-acp" });
    await r.sessions.create(r.request("s1"));
    expect(JSON.stringify(r.received("session/new")[0]?.params)).not.toContain("disallowedTools");
  });
});

describe("ACP adapter: sandbox", () => {
  const S1 = idOf("session", "s1");

  test("Missing confinement is refused", async () => {
    const r = await open({ configOptions: MODEL_OPTIONS, capabilities: { resume: true } });
    const { confinement: _, ...bare } = r.request("s1", { role: "reviewer" });
    const created = await r.sessions.create(bare);
    const resumed = await r.sessions.resume({ ...bare, agentSessionId: "stored-1" });
    expect(!created.ok && created.error.code).toBe("unavailable");
    expect(!resumed.ok && resumed.error.code).toBe("unavailable");
    expect(r.spawned).toEqual([]);
  });

  test("A confinement that locks nothing is refused", async () => {
    const r = await open({ configOptions: MODEL_OPTIONS, capabilities: { resume: true } });
    const request = r.request("s1", { role: "reviewer" });
    const unlocked = { ...request, confinement: { ...request.confinement!, lockedPaths: [] } };
    const created = await r.sessions.create(unlocked);
    const resumed = await r.sessions.resume({ ...unlocked, agentSessionId: "stored-1" });
    expect(!created.ok && created.error.code).toBe("unavailable");
    expect(!resumed.ok && resumed.error.code).toBe("unavailable");
    expect(r.spawned).toEqual([]);
  });

  /** What `claude-agent-acp` needs in the sandbox. */
  const CLAUDE_ACCESS = profileFor({ command: "claude-agent-acp", args: [] }).sandboxAccess("a/x");

  test.each(["create", "resume"] as const)("Resumed session is sandboxed (%s)", async (how) => {
    const r = await open(
      { configOptions: MODEL_OPTIONS, capabilities: { resume: true } },
      { command: "claude-agent-acp" },
    );
    const base = r.request("s1", { role: "reviewer" });
    const request = {
      ...base,
      confinement: {
        ...base.confinement!,
        writablePaths: [`${r.dir}/target`],
        writableFiles: [`${r.dir}/lock`],
      },
    };
    const opened =
      how === "create"
        ? await r.sessions.create(request)
        : await r.sessions.resume({ ...request, agentSessionId: "stored-1" });
    expect(opened.ok).toBe(true);
    expect(r.sandbox.wrapped).toEqual([
      { confinement: request.confinement, access: CLAUDE_ACCESS },
    ]);
  });

  test("the profile is released when the agent exits", async () => {
    const r = await open({ configOptions: MODEL_OPTIONS });
    await r.sessions.create(r.request("s1", { role: "scout" }));
    expect(r.sandbox.releases).toBe(0);
    await r.sessions.close(S1);
    expect(await until(() => r.sandbox.releases === 1)).toBe(true);
  });

  test("the profile is released when the setup fails", async () => {
    const { spawner } = wrappedSpawner((p) => ({
      ...p,
      get stdin(): WritableStream<Uint8Array> {
        throw new Error("no stdin");
      },
    }));
    const r = await open({}, { spawner });
    await r.sessions.create(r.request("s1", { role: "scout" }));
    expect(await until(() => r.sandbox.releases === 1)).toBe(true);
  });

  test("the profile is released when the process does not start", async () => {
    const spawner: AgentSpawner = {
      spawn() {
        throw new Error("no such program");
      },
    };
    const r = await open({}, { spawner });
    const created = await r.sessions.create(r.request("s1", { role: "scout" }));
    expect(!created.ok && created.error.code).toBe("unavailable");
    expect(r.sandbox.releases).toBe(1);
  });

  test("a close while the command is being wrapped spawns nothing", async () => {
    const inner = passThroughSandbox();
    const gate = Promise.withResolvers<void>();
    let asked = false;
    const r = await open(
      { configOptions: MODEL_OPTIONS },
      {
        sandbox: {
          async wrap(a, c, access) {
            asked = true;
            await gate.promise;
            return inner.wrap(a, c, access);
          },
        },
      },
    );
    const creating = r.sessions.create(r.request("s1", { role: "scout" }));
    await until(() => asked);
    await r.sessions.close(S1);
    gate.resolve();
    const created = await creating;
    expect(!created.ok && created.error.code).toBe("closed");
    expect(r.spawned).toEqual([]);
    expect(inner.releases).toBe(1);
  });

  test("Writing roles are not sandboxed", async () => {
    const r = await open({ configOptions: MODEL_OPTIONS }, { env: { TMPDIR: "/x" } });
    const confinement = {
      lockedPaths: [r.dir],
      scratch: "/s",
      tmp: "/s/tmp",
      writablePaths: [],
      writableFiles: [],
    };
    await r.sessions.create(r.request("s1", { role: "implementer", confinement }));
    expect(r.sandbox.wrapped).toEqual([]);
    expect(r.spawned[0]?.env.TMPDIR).toBe("/x");
    expect(r.spawned[0]?.env.TMP).toBeUndefined();
  });

  test("Temporary files go to the scratch folder", async () => {
    const r = await open({ configOptions: MODEL_OPTIONS }, { env: { TMPDIR: "/x" } });
    const request = r.request("s1", { role: "scout" });
    await r.sessions.create(request);
    const tmp = request.confinement!.tmp;
    expect(r.spawned[0]?.env).toMatchObject({ TMPDIR: tmp, TMP: tmp, TEMP: tmp });
  });

  test("a confined agent gets the daemon's environment without nono's settings", async () => {
    const r = await open(
      { configOptions: MODEL_OPTIONS },
      { env: { NONO_ALLOW: "/x", NODE_OPTIONS: "--no-warnings", HOME: "/h" } },
    );
    await r.sessions.create(r.request("s1", { role: "scout" }));
    expect(r.spawned[0]?.env).toMatchObject({ NODE_OPTIONS: "--no-warnings", HOME: "/h" });
    expect(r.spawned[0]?.env).not.toHaveProperty("NONO_ALLOW");
  });

  test("a sandbox refusal reaches the caller with its reason", async () => {
    const r = await open(
      { configOptions: MODEL_OPTIONS },
      { sandbox: { wrap: () => Promise.reject(new SandboxRefusal("the folder is too wide")) } },
    );
    const created = await r.sessions.create(r.request("s1", { role: "scout" }));
    expect(!created.ok && created.error).toEqual({
      code: "unavailable",
      message: "the folder is too wide",
      details: { sandboxRefusal: true },
    });
    expect(r.spawned).toEqual([]);
  });

  test.each(["close", "disposeAll"] as const)(
    "%s in the turn after the spawn resolves only when the process is gone",
    async (stop) => {
      let stopped: Promise<boolean> | undefined;
      let exited = false;
      const spawner: AgentSpawner = {
        spawn(a) {
          const proc = bunSpawner.spawn(a);
          void proc.exited.then(() => (exited = true));
          queueMicrotask(() => {
            const stopping = stop === "close" ? r.sessions.close(S1) : r.sessions.disposeAll();
            stopped = stopping.then(() => exited);
          });
          return proc;
        },
      };
      const r: Rig = await open({ configOptions: MODEL_OPTIONS }, { spawner });
      const created = await r.sessions.create(r.request("s1", { role: "scout" }));
      expect(!created.ok && created.error.code).toBe("closed");
      expect(await stopped).toBe(true);
    },
  );

  test("an agent command that does not exist fails although the wrapper starts", async () => {
    const r = await open(
      { configOptions: MODEL_OPTIONS },
      {
        sandbox: {
          wrap: async () => ({
            command: "/usr/bin/env",
            args: ["livespec-no-such-agent"],
            release: async () => {},
          }),
        },
      },
    );
    const created = await r.sessions.create(r.request("s1", { role: "scout" }));
    expect(!created.ok && created.error.code).toBe("failed");
    expect(r.spawned).toHaveLength(1);
    expect(await r.spawned[0]?.proc.exited).toBe(127);
    const state = await r.sessions.state(S1);
    expect(!state.ok && state.error.code).toBe("not-found");
  });
});

describe("ACP adapter: failures that are logged", () => {
  const S1 = idOf("session", "s1");
  const warned = (lines: readonly LogLine[]) =>
    lines.filter((l) => l.level === "warn").map(({ msg, fields }) => ({ msg, fields }));

  test("State folder that cannot be checked", async () => {
    const error = Object.assign(new Error("/home/u/.claude"), { code: "EACCES" });
    const r = await open(
      { configOptions: MODEL_OPTIONS },
      { sandbox: { wrap: () => Promise.reject(error) } },
    );
    const created = await r.sessions.create(r.request("s1", { role: "scout" }));
    expect(!created.ok && created.error.code).toBe("unavailable");
    expect(r.spawned).toEqual([]);
    expect(warned(r.logs)).toEqual([
      { msg: "agent process did not start", fields: { error: "Error", code: "EACCES" } },
    ]);
    expect(JSON.stringify(r.logs)).not.toContain("/home/u");
  });

  test("Process end cannot be observed", async () => {
    const sandbox = passThroughSandbox();
    const lines: LogLine[] = [];
    const exited = Promise.withResolvers<number | null>();
    const proc: AgentProcess = {
      stdin: new WritableStream(),
      stdout: new ReadableStream(),
      exited: exited.promise,
      stderrTail: () => "",
      kill: async () => {},
    };
    await spawnConfined(
      { sandbox, spawner: { spawn: () => proc }, logger: recordingLogger(lines) },
      {
        own: { command: "agent", args: [] },
        cwd: "/w",
        env: {},
        confinement: {
          lockedPaths: ["/w"],
          scratch: "/s",
          tmp: "/s/tmp",
          writablePaths: [],
          writableFiles: [],
        },
        access: NO_SANDBOX_ACCESS,
        ended: () => false,
        spawned: () => {},
      },
    );
    exited.reject(new TypeError("no status of /w"));
    expect(await until(() => sandbox.releases === 1)).toBe(true);
    expect(warned(lines)).toEqual([
      { msg: "agent process end not observed", fields: { error: "TypeError" } },
    ]);
  });

  test.each([
    ["Agent refuses the close", { closeError: true }, { error: "AcpRequestError" }],
    ["Agent does not answer the close", { silentOn: ["session/close"] }, { code: "timeout" }],
  ])("%s", async (_name, scenario, fields) => {
    const r = await open({
      configOptions: MODEL_OPTIONS,
      capabilities: { close: true },
      ...scenario,
    });
    await r.sessions.create(r.request("s1"));
    expect(await r.sessions.close(S1)).toEqual({ ok: true, value: undefined });
    await r.spawned[0]?.proc.exited;
    expect(r.received("session/close")).toHaveLength(1);
    expect(warned(r.logs)).toEqual([
      { msg: "agent session not closed", fields: { sessionId: S1, ...fields } },
    ]);
  });
});

describe("ACP adapter: closing over a hung agent", () => {
  test("Closing a session rejects a request its agent never answers", async () => {
    const id = idOf("session", "s1");
    const r = await open(
      {
        configOptions: MODEL_OPTIONS,
        capabilities: { steering: true },
        silentOn: ["_session/steering"],
        defaultTurn: { hold: true },
      },
      { command: "pi-acp" },
    );
    await r.sessions.create(r.request("s1"));
    await r.sessions.deliver(id, { inputId: idOf("input", "i1"), text: "go" });
    const pending = r.sessions.deliver(id, { inputId: idOf("input", "i2"), text: "more" });
    expect(await until(() => r.received("_session/steering").length === 1)).toBe(true);
    await r.sessions.close(id);
    const delivered = await pending;
    expect(!delivered.ok && delivered.error.code).toBe("closed");
    expect(await r.spawned[0]?.proc.exited).not.toBeUndefined();
  });
});
