import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as sdk from "@agentclientprotocol/sdk";
import { idOf } from "@livespec/contracts";
import type { WorkerAgent } from "../../domain/values.ts";
import { fakeAgentCommand } from "../../../test/fixtures/paths.ts";
import { createAcpProbe } from "./index.ts";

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

async function records(): Promise<Record<string, unknown>[]> {
  const text = await readFile(join(dir, "record"), "utf8").catch(() => "");
  return text
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l));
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

async function failure(scenario: Record<string, unknown>, timeoutMs: number) {
  const result = await createAcpProbe().check(await agentFor(scenario), { timeoutMs });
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
    const error = await failure({ mode: "hang-initialize" }, 200);
    expect(error.code).toBe("timeout");
    expect(alive(await recordedPid())).toBe(false);
  });

  test("agent that hangs after the session is opened", async () => {
    const error = await failure({ mode: "hang-set-config" }, 400);
    expect(error.code).toBe("timeout");
    expect(alive(await recordedPid())).toBe(false);
  });

  test("agent without a model option", async () => {
    const error = await failure({ mode: "no-model-option" }, 5_000);
    expect(error.code).toBe("protocol-error");
    expect(error.message).toContain("no model option");
  });

  test("garbage on stdout is a protocol error", async () => {
    const error = await failure({ mode: "garbage-stdout" }, 500);
    expect(error.code).toBe("protocol-error");
    expect(alive(await recordedPid())).toBe(false);
  });

  test("agent that exits after initialize", async () => {
    const started = Date.now();
    const error = await failure({ mode: "exit-after-initialize" }, 10_000);
    expect(error.code).toBe("protocol-error");
    expect(Date.now() - started).toBeLessThan(2_000);
  });
});
