import { afterEach, describe, expect, test } from "bun:test";
import { idOf, type SessionUpdate } from "@livespec/contracts";
import { profileFor } from "../domain/profiles.ts";
import { claudeFixture } from "../testing/fixtures/claude.ts";
import { opencodeFixture } from "../testing/fixtures/opencode.ts";
import { rig, until, type Rig } from "./test-support.ts";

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

const OPENCODE = profileFor({ command: "opencode", args: ["acp"] });
const CLAUDE = profileFor({ command: "claude-agent-acp", args: [] });

describe("recorded agent fixtures", () => {
  test("Recorded opencode answers", async () => {
    const r = await open(opencodeFixture, { forAgent: () => OPENCODE });
    const created = await r.sessions.create(
      r.request("s1", {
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
  });

  test("Recorded claude modes", async () => {
    const r = await open(claudeFixture, { forAgent: () => CLAUDE });
    const created = await r.sessions.create(
      r.request("s1", {
        role: "reviewer",
        model: { agentId: AGENT, modelId: "default" },
      }),
    );
    expect(created.ok).toBe(true);
    expect(warnings(r.watch(S1))).toEqual([]);
    expect(r.received("session/set_mode").map((x) => x.params)).toEqual([
      { sessionId: "agent-session-1", modeId: "bypassPermissions" },
    ]);
  });

  test("Recorded claude usage", async () => {
    const r = await open(claudeFixture, { forAgent: () => CLAUDE });
    await r.sessions.create(
      r.request("s1", {
        role: "implementer",
        model: { agentId: AGENT, modelId: "default" },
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
