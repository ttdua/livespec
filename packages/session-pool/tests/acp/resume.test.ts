import { afterEach, describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { promptTexts, rig, until, type Rig } from "./test-support.ts";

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
const OPTIONS = [
  { id: "model", category: "model", current: "a/x", values: ["a/x", "a/y"] },
  { id: "effort", category: "thought_level", current: "low", values: ["low", "medium"] },
];

describe("ACP adapter: resume", () => {
  test("Load replay is not reported", async () => {
    const r = await open({
      capabilities: { loadSession: true },
      replay: ["old 1", "old 2"],
      configOptions: OPTIONS,
    });
    const resumed = await r.sessions.resume({ ...r.request("s1"), agentSessionId: "stored-1" });
    expect(resumed).toEqual({ ok: true, value: { sessionId: S1, agentSessionId: "stored-1" } });
    const updates = r.watch(S1);
    expect(updates.filter((u) => u.kind === "message")).toEqual([]);
    expect(r.received("session/load")[0]?.params).toMatchObject({
      sessionId: "stored-1",
      cwd: r.dir,
    });
    // Model and effort are selected as at creation.
    expect(r.received("session/set_config_option").map((x) => x.params)).toEqual([
      { sessionId: "stored-1", configId: "effort", value: "medium" },
    ]);
  });

  test("Mode is set again on resume", async () => {
    const r = await open(
      {
        capabilities: { resume: true },
        configOptions: OPTIONS,
        modes: { current: "default", available: ["default", "bypassPermissions"] },
      },
      { command: "claude-agent-acp" },
    );
    const resumed = await r.sessions.resume({ ...r.request("s1"), agentSessionId: "stored-1" });
    expect(resumed.ok).toBe(true);
    const order = r
      .received()
      .map((x) => x.method)
      .filter((m) => m === "session/resume" || m === "session/set_mode");
    expect(order).toEqual(["session/resume", "session/set_mode"]);
    expect(r.received("session/set_mode")[0]?.params).toMatchObject({
      sessionId: "stored-1",
      modeId: "bypassPermissions",
    });
  });

  test("resume is preferred over load", async () => {
    const r = await open(
      {
        capabilities: { loadSession: true, resume: true },
        configOptions: OPTIONS,
      },
      { command: "pi-acp" },
    );
    const resumed = await r.sessions.resume({
      ...r.request("s1", { skillPaths: ["/s/a"] }),
      agentSessionId: "stored-1",
    });
    expect(resumed.ok).toBe(true);
    expect(r.received("session/load")).toEqual([]);
    expect(r.received("session/resume")[0]?.params).toMatchObject({
      sessionId: "stored-1",
      _meta: { piAcp: { skills: ["/s/a"] } },
    });
  });

  test("an agent with neither resume nor load fails with unavailable", async () => {
    const r = await open({ configOptions: OPTIONS });
    const resumed = await r.sessions.resume({ ...r.request("s1"), agentSessionId: "stored-1" });
    expect(!resumed.ok && resumed.error.code).toBe("unavailable");
    expect(await until(() => r.spawned.length === 1)).toBe(true);
    expect(await r.spawned[0]?.proc.exited).not.toBeUndefined();
  });

  test("a resume error answer fails the resume", async () => {
    const r = await open({ capabilities: { resume: true }, resumeError: true });
    const resumed = await r.sessions.resume({ ...r.request("s1"), agentSessionId: "stored-1" });
    expect(!resumed.ok && resumed.error.code).toBe("failed");
  });

  test("no preamble on resume", async () => {
    const r = await open({ capabilities: { resume: true }, configOptions: OPTIONS });
    await r.sessions.resume({
      ...r.request("s1", { preamble: "P", effort: "low" }),
      agentSessionId: "stored-1",
    });
    const updates = r.watch(S1);
    await r.sessions.deliver(S1, { inputId: idOf("input", "i1"), text: "a" });
    expect(await until(() => updates.some((u) => u.kind === "turn-ended"))).toBe(true);
    expect(promptTexts(r)).toEqual([["a"]]);
  });

  test("resume after close starts a new process on the same agent session", async () => {
    const r = await open({ capabilities: { resume: true }, configOptions: OPTIONS });
    const created = await r.sessions.create(r.request("s1"));
    if (!created.ok) throw new Error(created.error.message);
    await r.sessions.close(S1);
    const resumed = await r.sessions.resume({
      ...r.request("s1"),
      agentSessionId: created.value.agentSessionId,
    });
    expect(resumed.ok && resumed.value.agentSessionId).toBe(created.value.agentSessionId);
    expect(r.spawned).toHaveLength(2);
    expect(await r.sessions.state(S1)).toEqual({ ok: true, value: "idle" });
  });
});
