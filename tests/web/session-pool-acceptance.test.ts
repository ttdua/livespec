import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, symlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { isRecord, type ChangeId, type InputId, type SessionId } from "@livespec/contracts";
import type { Scope } from "@livespec/di";
import {
  fakeAcpAgentCommand,
  linkFakeAgent,
  type FakeAcpScenario,
} from "@livespec/session-pool/testing";
import {
  InputQueueToken,
  McpOriginToken,
  SessionPoolToken,
  SessionTokensToken,
  StoreToken,
} from "../../apps/web/src/lib/server/composition/tokens.ts";
import {
  changeWorktreeOf,
  createWorld,
  mainSessionOf,
  MODEL_ID,
  seedProject,
  startChange,
  until,
  wireSessions,
  type SessionWorld,
} from "./support/sessions.ts";

const ORIGIN = "http://127.0.0.1:4321";
const CONFIG = [
  { id: "model", category: "model", current: MODEL_ID, values: [MODEL_ID] },
  { id: "level", category: "thought_level", current: "medium", values: ["low", "medium", "high"] },
];

type Received = { method: string; params: unknown };

let world: SessionWorld | undefined;
const apps: Scope[] = [];
afterEach(async () => {
  // Disposal kills the agent processes before the temp dir goes.
  for (const app of apps.splice(0)) await app.dispose().catch(() => undefined);
  await world?.dispose();
  world = undefined;
});

/** Writes the fake agent's scenario; the agent reads it at each process start. */
async function writeScenario(w: SessionWorld, record: string, s: Partial<FakeAcpScenario>) {
  const path = join(w.dir, "scenario.json");
  await writeFile(path, JSON.stringify({ record, configOptions: CONFIG, ...s }));
  return path;
}

function received(record: string, method?: string): Received[] {
  if (!existsSync(record)) return [];
  const out: Received[] = [];
  for (const line of readFileSync(record, "utf8").split("\n")) {
    if (line === "") continue;
    const entry: unknown = JSON.parse(line);
    if (!isRecord(entry) || typeof entry.method !== "string") continue;
    if (method === undefined || entry.method === method) {
      out.push({ method: entry.method, params: entry.params });
    }
  }
  return out;
}

/** Text blocks of every `session/prompt` and `_session/steering` request, in order. */
function sentTexts(record: string): string[] {
  return received(record)
    .filter((r) => r.method === "session/prompt" || r.method === "_session/steering")
    .flatMap((r) => {
      const prompt = isRecord(r.params) ? r.params.prompt : undefined;
      if (!Array.isArray(prompt)) return [];
      return prompt.flatMap((b) => (isRecord(b) && typeof b.text === "string" ? [b.text] : []));
    });
}

function bearerIn(params: unknown): string {
  const servers = isRecord(params) && Array.isArray(params.mcpServers) ? params.mcpServers : [];
  for (const s of servers) {
    if (!isRecord(s) || s.name !== "livespec" || !Array.isArray(s.headers)) continue;
    for (const h of s.headers) {
      if (isRecord(h) && h.name === "Authorization" && typeof h.value === "string") {
        return h.value.slice("Bearer ".length);
      }
    }
  }
  throw new Error("no livespec bearer sent");
}

async function inputState(app: Scope, id: InputId) {
  const found = await app.resolve(InputQueueToken).get(id);
  return found.ok ? found.value.state : undefined;
}

/**
 * True once both Inputs are `read`, the session is `idle` and the fake agent recorded both texts.
 * Each alone is not enough: `read` is stored before the prompt is recorded, and `idle` holds before
 * the Inputs are handed over, so all three are needed.
 */
async function restartDelivered(
  app: Scope,
  w: {
    changeId: ChangeId;
    session: SessionId;
    inputs: readonly InputId[];
    texts: readonly string[];
    record: string;
  },
): Promise<boolean> {
  const states = await Promise.all(w.inputs.map((id) => inputState(app, id)));
  if (!states.every((s) => s === "read")) return false;
  const sessions = await app.resolve(SessionPoolToken).listSessions({ changeId: w.changeId });
  if (sessions.find((s) => s.id === w.session)?.state !== "idle") return false;
  const sent = sentTexts(w.record).join("\n");
  return w.texts.every((t) => sent.includes(t));
}

/** Wires the real ACP adapter, seeds a project whose pool agent is the fake, starts a change. */
async function startOnFake(
  w: SessionWorld,
  scenario: string,
  o: { breaksCache?: boolean; command?: string } = {},
): Promise<{
  app: Scope;
  session: SessionId;
  projectId: Awaited<ReturnType<typeof seedProject>>["projectId"];
  changeId: Awaited<ReturnType<typeof startChange>>;
}> {
  const app = wireSessions(w);
  apps.push(app);
  const fake = fakeAcpAgentCommand(scenario);
  const { projectId } = await seedProject(w, app, {
    command: o.command ?? fake.command,
    args: fake.args,
    ...(o.breaksCache === undefined ? {} : { breaksCache: o.breaksCache }),
  });
  app.resolve(McpOriginToken).set(ORIGIN);
  const changeId = await startChange(app, projectId);
  const session = await mainSessionOf(app, changeId);
  if (session === undefined) throw new Error("no main session stored");
  return { app, session, projectId, changeId };
}

describe("session pool acceptance (real ACP adapter, fake agent)", () => {
  test("Input reaches a running session at its next step", async () => {
    world = await createWorld();
    const record = join(world.dir, "record.jsonl");
    const scenario = await writeScenario(world, record, {
      capabilities: { steering: true },
      turns: [{ hold: { steer: "ci failed on main" } }],
    });
    const { app, session, projectId } = await startOnFake(world, scenario, {
      command: await linkFakeAgent(world.dir, "pi-acp"),
    });
    await until(() => received(record, "session/prompt").length === 1, "first prompt", 2000);
    // Start also steers the first phase entry into the running turn; wait for it first.
    await until(() => received(record, "_session/steering").length === 1, "phase entry", 2000);

    const pool = app.resolve(SessionPoolToken);
    const signal = await pool.enqueue(session, {
      projectId,
      class: "signal",
      text: "ci failed on main",
      idempotencyKey: "signal-1",
    });
    if (!signal.ok) throw new Error(signal.error.code);
    // Start also steers the first phase entry in; the signal is the one that names the CI failure.
    const signalSteers = () =>
      received(record, "_session/steering").filter((r) =>
        JSON.stringify(r.params).includes("ci failed on main"),
      );
    await until(() => signalSteers().length === 1, "steering", 2000);
    expect(sentTexts(record).some((t) => t.includes("ci failed on main"))).toBe(true);
    expect(received(record, "session/prompt")).toHaveLength(1);
    await until(
      async () => (await inputState(app, signal.value.id)) === "read",
      "signal read",
      2000,
    );
  }, 20_000);

  test("diff paths are relative in a working directory behind a symbolic link", async () => {
    world = await createWorld();
    const link = changeWorktreeOf(world);
    const real = join(world.dir, "real-worktree");
    await mkdir(real);
    await mkdir(dirname(link), { recursive: true });
    await symlink(real, link);
    const record = join(world.dir, "record.jsonl");
    const content = [`${real}/src/a.ts`, `${link}/src/b.ts`, `${world.dir}/c.ts`].map((path) => ({
      type: "diff" as const,
      path,
      oldText: "one",
      newText: "two",
    }));
    const scenario = await writeScenario(world, record, {
      turns: [{ tools: [{ id: "t1", title: "Edit", status: "completed", content }] }],
    });
    const { app, session } = await startOnFake(world, scenario);
    const pool = app.resolve(SessionPoolToken);
    const edit = async () =>
      (await pool.activity(session, { after: 0, limit: 50 })).find((r) => r.summary !== undefined);
    await until(async () => (await edit()) !== undefined, "edit", 2000);
    expect(received(record, "session/new")[0]?.params).toMatchObject({ cwd: real });
    const paths = ["src/a.ts", "src/b.ts", `${world.dir}/c.ts`];
    const row = await edit();
    expect(row?.summary?.files.map((f) => f.path)).toEqual(paths);
    const detail = await pool.activityDetail(session, row?.seq ?? 0);
    expect(detail?.diffs.map((d) => d.path)).toEqual(paths);
  });

  test("Restart delivers unread Inputs once", async () => {
    world = await createWorld();
    const first = join(world.dir, "record-1.jsonl");
    const scenario = await writeScenario(world, first, {
      capabilities: { resume: true, mcpHttp: true },
      sessionId: "agent-session-7",
      turns: [{ hold: true }],
    });
    const { app, session, projectId, changeId } = await startOnFake(world, scenario);
    await until(() => received(first, "session/prompt").length === 1, "first prompt", 2000);
    const oldBearer = bearerIn(received(first, "session/new")[0]?.params);
    // No steering: an Input sent while the turn runs is held, delivered but not read.
    const held = await app.resolve(SessionPoolToken).enqueue(session, {
      projectId,
      class: "instruction",
      text: "first held",
      idempotencyKey: "held-1",
    });
    if (!held.ok) throw new Error(held.error.code);
    await until(async () => (await inputState(app, held.value.id)) === "delivered", "held", 2000);
    // Straight on the queue, so nothing delivers it before the restart.
    const queued = await app.resolve(InputQueueToken).enqueue({
      projectId,
      sessionId: session,
      class: "instruction",
      text: "second queued",
      idempotencyKey: "queued-1",
    });
    if (!queued.ok) throw new Error(queued.error.code);
    expect(await inputState(app, queued.value.input.id)).toBe("queued");
    apps.splice(apps.indexOf(app), 1);
    await app.dispose();

    const second = join(world.dir, "record-2.jsonl");
    await writeScenario(world, second, { capabilities: { resume: true, mcpHttp: true } });
    const restarted = wireSessions(world);
    apps.push(restarted);
    restarted.resolve(McpOriginToken).set(ORIGIN);
    await until(
      () =>
        restartDelivered(restarted, {
          changeId,
          session,
          inputs: [held.value.id, queued.value.input.id],
          texts: ["first held", "second queued"],
          record: second,
        }),
      "both Inputs read and the session idle",
      2000,
    );

    const resumed = received(second, "session/resume");
    expect(resumed).toHaveLength(1);
    const resumeParams = resumed[0]?.params;
    expect(isRecord(resumeParams) && resumeParams.sessionId).toBe("agent-session-7");
    const methods = received(second).map((r) => r.method);
    expect(methods.indexOf("session/resume")).toBeLessThan(methods.indexOf("session/prompt"));
    const texts = sentTexts(second).join("\n");
    expect(texts.split("first held")).toHaveLength(2);
    expect(texts.split("second queued")).toHaveLength(2);
    expect(texts.indexOf("first held")).toBeLessThan(texts.indexOf("second queued"));
    expect(texts).not.toContain("Cap per IP");

    const tokens = restarted.resolve(SessionTokensToken);
    expect(tokens.resolve(bearerIn(resumeParams))?.sessionId).toBe(session);
    expect(tokens.resolve(oldBearer)).toBeUndefined();
  }, 20_000);

  test("Flagged model is never changed", async () => {
    world = await createWorld();
    const record = join(world.dir, "record.jsonl");
    const scenario = await writeScenario(world, record, {});
    const { app, session, projectId } = await startOnFake(world, scenario, { breaksCache: true });
    const pool = app.resolve(SessionPoolToken);
    // Start sends the context Input, then the first phase entry as a second turn.
    await until(() => received(record, "session/prompt").length === 2, "context turn", 2000);
    const levelSets = () =>
      received(record, "session/set_config_option").filter(
        (r) => isRecord(r.params) && r.params.configId === "level",
      ).length;
    const before = levelSets();
    const gate = await pool.enqueue(
      session,
      { projectId, class: "instruction", text: "gate approved", idempotencyKey: "gate-1" },
      { kind: "gate", id: "gate-1" },
    );
    if (!gate.ok) throw new Error(gate.error.code);
    await until(() => sentTexts(record).some((t) => t.includes("gate approved")), "gate", 2000);
    expect(levelSets()).toBe(before);
    const decisions = await app
      .resolve(StoreToken)
      .selectFrom("decider_decision_triggers")
      .select(["kind", "trigger_id"])
      .execute();
    expect(decisions.filter((d) => d.trigger_id === "gate-1")).toEqual([]);
  }, 20_000);
});
