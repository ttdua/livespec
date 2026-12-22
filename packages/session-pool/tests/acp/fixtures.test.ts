import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { InitializeResponse } from "@agentclientprotocol/sdk";
import { idOf, type SessionUpdate } from "@livespec/contracts";
import * as v from "valibot";
import { fakeAcpAgentCommand } from "../testing/fake-agent.ts";
import { claudeFixture } from "../testing/fixtures/claude.ts";
import { opencodeFixture } from "../testing/fixtures/opencode.ts";
import { rig, until, type Rig } from "./test-support.ts";
import { STEERING_IDLE_META } from "../../src/acp/v1/connection.ts";
import { agentInfoOf, steeringOutcome } from "../../src/acp/v1/decode.ts";

const rigs: Rig[] = [];
afterEach(async () => {
  await Promise.all(rigs.splice(0).map((r) => r.dispose()));
});
async function open(...a: Parameters<typeof rig>): Promise<Rig> {
  const r = await rig(...a);
  rigs.push(r);
  return r;
}

const S1 = idOf("session", "s1");
const INPUT = idOf("input", "i1");
const AGENT = idOf("agent", "fake");
const warnings = (updates: readonly SessionUpdate[]) =>
  updates.flatMap((u) => (u.kind === "warning" ? [u.message] : []));

const OPENCODE_READ_ONLY_CONFIG = '{"permission":{"edit":"ask"}}';

describe("recorded agent fixtures", () => {
  test("Recorded opencode answers", async () => {
    // The command's file name selects the profile through profileFor.
    const r = await open(opencodeFixture, { command: "opencode" });
    const created = await r.sessions.create(
      r.request("s1", {
        role: "reviewer",
        model: { agentId: AGENT, modelId: "9router/gpt-6-luna" },
        effort: "high",
      }),
    );
    expect(created.ok).toBe(true);
    expect(warnings(r.watch(S1))).toEqual([]);
    expect(r.received("session/set_config_option").map((x) => x.params)).toEqual([
      { sessionId: "agent-session-1", configId: "model", value: "9router/gpt-6-luna" },
      { sessionId: "agent-session-1", configId: "effort", value: "high" },
    ]);
    // Only the opencode profile sets this read-only variable for a reviewer.
    expect(r.spawned[0]?.env.OPENCODE_CONFIG_CONTENT).toBe(OPENCODE_READ_ONLY_CONFIG);
  });

  test("Recorded claude modes", async () => {
    const r = await open(claudeFixture, { command: "claude-agent-acp" });
    const created = await r.sessions.create(
      r.request("s1", {
        role: "reviewer",
        model: { agentId: AGENT, modelId: "default" },
        effort: "medium",
      }),
    );
    expect(created.ok).toBe(true);
    expect(warnings(r.watch(S1))).toEqual([]);
    expect(r.received("session/set_mode").map((x) => x.params)).toEqual([
      { sessionId: "agent-session-1", modeId: "bypassPermissions" },
    ]);
  });

  test("Recorded claude usage", async () => {
    const r = await open(claudeFixture, { command: "claude-agent-acp" });
    await r.sessions.create(
      r.request("s1", {
        role: "implementer",
        model: { agentId: AGENT, modelId: "default" },
        effort: "medium",
      }),
    );
    const updates = r.watch(S1);
    await r.sessions.deliver(S1, { inputId: INPUT, text: "hi" });
    expect(await until(() => updates.some((u) => u.kind === "turn-ended"))).toBe(true);
    const ended = updates.find((u) => u.kind === "turn-ended");
    expect(ended).toMatchObject({
      kind: "turn-ended",
      usage: { input: 1200, output: 40, cacheRead: 1000, cacheWrite: 0 },
    });
  });
});

const recordedSteering = v.object({
  source: v.string(),
  initializeMeta: v.record(v.string(), v.unknown()),
  exchanges: v.array(
    v.object({
      state: v.picklist(["running", "idle"]),
      request: v.object({
        prompt: v.array(v.record(v.string(), v.unknown())),
        _meta: v.record(v.string(), v.unknown()),
      }),
      answer: v.record(v.string(), v.unknown()),
    }),
  ),
});

describe("recorded pi-acp steering exchange", () => {
  test("Recorded pi-acp exchange decodes", () => {
    const url = new URL("../testing/fixtures/pi-acp-steering.json", import.meta.url);
    const recorded = v.parse(recordedSteering, JSON.parse(readFileSync(url, "utf8")));
    const init: InitializeResponse = { protocolVersion: 1, _meta: recorded.initializeMeta };
    expect(agentInfoOf(init).steering).toBe(true);
    expect(recorded.exchanges.map((e) => e.state)).toEqual(["running", "idle"]);
    expect(recorded.exchanges.map((e) => steeringOutcome(e.answer))).toEqual([
      "steered",
      "prompt-required",
    ]);
    for (const e of recorded.exchanges) expect(e.request._meta).toEqual(STEERING_IDLE_META);
  });
});

describe("fake agent scenario", () => {
  test("Old hold form is refused", async () => {
    const dir = await mkdtemp(join(tmpdir(), "livespec-fake-"));
    try {
      const record = join(dir, "record.jsonl");
      const scenarioPath = join(dir, "scenario.json");
      await writeFile(scenarioPath, JSON.stringify({ record, turns: [{ hold: "steer" }] }));
      const { command, args } = fakeAcpAgentCommand(scenarioPath);
      const proc = Bun.spawn([command, ...args], {
        stdin: "pipe",
        stdout: "pipe",
        stderr: "pipe",
      });
      void proc.stdin.write(
        `${JSON.stringify({ jsonrpc: "2.0", id: 0, method: "initialize", params: { protocolVersion: 1 } })}\n`,
      );
      await proc.stdin.end();
      const [stderr, stdout, code] = await Promise.all([
        new Response(proc.stderr).text(),
        new Response(proc.stdout).text(),
        proc.exited,
      ]);
      expect(code).not.toBe(0);
      expect(stderr).toContain("hold");
      expect(stdout).toBe("");
      expect(existsSync(record)).toBe(false);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
