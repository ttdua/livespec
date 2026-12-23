import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as sdk from "@agentclientprotocol/sdk";
import * as v from "valibot";
import { idOf } from "@livespec/contracts";
import { ManualTimers } from "@livespec/contracts/fakes";
import type { WorkerAgent } from "../../../src/domain/values.ts";
import { fakeAgentCommand } from "../../fixtures/paths.ts";
import { createAcpProbe } from "../../../src/adapters/acp-probe/index.ts";

const MODELS = [
  { id: "anthropic/claude-opus-5", levels: ["off", "low", "high"] },
  { id: "openai/gpt-6", levels: ["low", "medium"] },
];

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "acp-probe-test-"));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

async function agentFor(scenario: Record<string, unknown>): Promise<WorkerAgent> {
  const scenarioPath = join(dir, "scenario.json");
  await writeFile(
    scenarioPath,
    JSON.stringify({ models: MODELS, record: join(dir, "record"), ...scenario }),
  );
  const { command, args } = fakeAgentCommand(scenarioPath);
  return {
    id: idOf("agent", "pi"),
    command,
    args,
    skillDelivery: "flag",
    sessionLimit: 1,
    enabled: true,
  };
}

const recordLine = v.pipe(
  v.string(),
  v.parseJson(),
  v.looseObject({ pid: v.optional(v.number()), method: v.optional(v.string()) }),
);

async function records() {
  const text = await readFile(join(dir, "record"), "utf8").catch(() => "");
  return text
    .split("\n")
    .filter(Boolean)
    .map((l) => v.parse(recordLine, l));
}

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

async function recordedPid(): Promise<number> {
  const pid = (await records()).find((r) => "pid" in r)?.pid;
  if (typeof pid !== "number") throw new Error("no pid recorded");
  return pid;
}

/** Checks an agent that fails by itself; the manual deadline never fires, however slow its start is. */
async function failure(scenario: Record<string, unknown>) {
  const probe = createAcpProbe({ timers: new ManualTimers() });
  const result = await probe.check(await agentFor(scenario));
  if (result.ok) throw new Error("expected failure");
  return result.error;
}

type Records = Awaited<ReturnType<typeof records>>;

/** Starts a probe with a manual deadline, waits for the start-up signal, fires the deadline. */
async function expireAfter(scenario: Record<string, unknown>, ready: (recs: Records) => boolean) {
  const timers = new ManualTimers();
  const pending = createAcpProbe({ timers }).check(await agentFor(scenario), {
    timeoutMs: 600_000,
  });
  let observed = false;
  for (let i = 0; i < 300 && !observed; i++) {
    observed = ready(await records()) && timers.pending() === 1;
    if (!observed) await Bun.sleep(10);
  }
  if (!observed) throw new Error("start-up signal not observed");
  expect(timers.runPending()).toBe(1);
  const result = await pending;
  expect(result.ok).toBe(false);
  if (result.ok) throw new Error("expected failure");
  return result.error;
}

describe("acp sdk surface", () => {
  test("exports what the probe needs", () => {
    expect(typeof sdk.client).toBe("function");
    expect(typeof sdk.agent).toBe("function");
    expect(typeof sdk.ndJsonStream).toBe("function");
    expect(sdk.PROTOCOL_VERSION).toBe(1);
  });
});

describe("createAcpProbe", () => {
  test("models are discovered from a fake ACP agent", async () => {
    const result = await createAcpProbe().check(await agentFor({ close: true }), {
      timeoutMs: 10_000,
    });
    expect(result).toEqual({
      ok: true,
      value: {
        models: [
          { id: "anthropic/claude-opus-5", thinkingLevels: ["off", "low", "high"] },
          { id: "openai/gpt-6", thinkingLevels: ["low", "medium"] },
        ],
      },
    });
  });

  test("probe session is closed", async () => {
    await createAcpProbe().check(await agentFor({ close: true }), { timeoutMs: 10_000 });
    const methods = (await records()).map((r) => r.method).filter(Boolean);
    expect(methods).toContain("session/close");
    expect(methods.at(-1)).toBe("session/close");
    expect(alive(await recordedPid())).toBe(false);
  });

  test("session/close is skipped when not advertised", async () => {
    await createAcpProbe().check(await agentFor({ close: false }), { timeoutMs: 10_000 });
    expect((await records()).map((r) => r.method)).not.toContain("session/close");
  });

  test("command that cannot start", async () => {
    const agent: WorkerAgent = { ...(await agentFor({})), command: "/nonexistent/acp", args: [] };
    const result = await createAcpProbe().check(agent, { timeoutMs: 2_000 });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("start-failed");
    expect(result.error.message).toContain("/nonexistent/acp");
  });

  test("agent that never answers", async () => {
    const error = await expireAfter({ mode: "hang-initialize" }, (recs) =>
      recs.some((r) => "pid" in r),
    );
    expect(error.code).toBe("timeout");
    expect(alive(await recordedPid())).toBe(false);
  });

  test("agent that spawned a grandchild leaves no process behind", async () => {
    const error = await expireAfter(
      { mode: "spawn-grandchild" },
      (recs) => recs.some((r) => "pid" in r) && recs.some((r) => "grandchildPid" in r),
    );
    expect(error.code).toBe("timeout");
    const grandchild = (await records()).find((r) => "grandchildPid" in r)?.grandchildPid;
    if (typeof grandchild !== "number") throw new Error("no grandchild pid recorded");
    expect(alive(await recordedPid())).toBe(false);
    expect(alive(grandchild)).toBe(false);
  });

  test("agent that hangs after the session is opened", async () => {
    const error = await expireAfter(
      { mode: "hang-set-config" },
      (recs) =>
        recs.some((r) => "pid" in r) && recs.some((r) => r.method === "session/set_config_option"),
    );
    expect(error.code).toBe("timeout");
    expect(alive(await recordedPid())).toBe(false);
  });

  test("agent without a model option", async () => {
    const error = await failure({ mode: "no-model-option" });
    expect(error.code).toBe("protocol-error");
    expect(error.message).toContain("no model option");
  });

  test("garbage on stdout is a protocol error", async () => {
    const error = await failure({ mode: "garbage-stdout" });
    expect(error.code).toBe("protocol-error");
    expect(alive(await recordedPid())).toBe(false);
  });

  test("agent that answers session/close and exits at once still succeeds", async () => {
    for (let i = 0; i < 5; i++) {
      const result = await createAcpProbe().check(
        await agentFor({ mode: "close-and-exit", close: true }),
        {
          timeoutMs: 10_000,
        },
      );
      expect(result.ok).toBe(true);
      if (result.ok) expect(result.value.models.map((m) => m.id)).toEqual(MODELS.map((m) => m.id));
    }
  });

  test("temp dir is removed after success and after a spawn failure", async () => {
    const dirs: string[] = [];
    const probe = createAcpProbe({ onSpawn: (cwd) => dirs.push(cwd) });
    await probe.check(await agentFor({ close: true }), { timeoutMs: 10_000 });
    await probe.check({ ...(await agentFor({})), command: "/nonexistent/acp", args: [] });
    expect(dirs).toHaveLength(2);
    for (const d of dirs) expect(existsSync(d)).toBe(false);
  });

  test("partial non-JSON line at stdout end is a protocol error", async () => {
    const error = await failure({ mode: "partial-garbage" });
    expect(error.code).toBe("protocol-error");
  });

  test("stderr in messages is capped and stripped of control characters", async () => {
    const error = await failure({ mode: "noisy-exit" });
    expect(error.code).toBe("protocol-error");
    const codes = Array.from(error.message).map((c) => c.charCodeAt(0));
    expect(codes.every((c) => c === 9 || c === 10 || (c >= 32 && c !== 127))).toBe(true);
    expect(error.message).not.toContain("[31m");
    expect(error.message.length).toBeLessThan(1_500);
  });

  test("agent that exits after initialize", async () => {
    const error = await failure({ mode: "exit-after-initialize" });
    expect(error.code).toBe("protocol-error");
    expect(alive(await recordedPid())).toBe(false);
  });
});
