import { afterEach, describe, expect, test } from "bun:test";
import { idOf, ZERO_USAGE, type InputId, type SessionUpdate } from "@livespec/contracts";
import * as v from "valibot";
import type { PromptAnswer, SteeringOutcome } from "../../src/acp/protocol.ts";
import { promptTexts, rig, until, type Rig } from "./test-support.ts";
import { SessionTurns, type TurnIo } from "../../src/acp/turns.ts";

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
const [i1, i2, i3] = ["i1", "i2", "i3"].map((n) => idOf("input", n));
if (i1 === undefined || i2 === undefined || i3 === undefined) throw new Error("unreachable");

const boundaries = (updates: readonly SessionUpdate[]) =>
  updates.filter((u) => u.kind === "turn-started" || u.kind === "turn-ended");
const ended = (updates: readonly SessionUpdate[]) => updates.filter((u) => u.kind === "turn-ended");

async function started(r: Rig, preamble?: string) {
  const req = r.request("s1", preamble === undefined ? {} : { preamble });
  const created = await r.sessions.create(req);
  if (!created.ok) throw new Error(created.error.message);
  return r.watch(S1);
}

describe("ACP adapter: turns over the fake agent", () => {
  test("Steering agent takes the Input at its next step", async () => {
    const r = await open(
      { capabilities: { steering: true }, turns: [{ hold: { steer: "steer-b" } }] },
      { command: "pi-acp", propagator: { inject: () => ({ "sentry-trace": "T" }) } },
    );
    const updates = await started(r);
    expect(await r.sessions.deliver(S1, { inputId: i1, text: "a" })).toEqual({
      ok: true,
      value: "started",
    });
    expect(await r.sessions.deliver(S1, { inputId: i2, text: "steer-b" })).toEqual({
      ok: true,
      value: "steered",
    });
    expect(promptTexts(r, "_session/steering")).toEqual([["steer-b"]]);
    expect(r.received("_session/steering")[0]?.params).toMatchObject({
      _meta: { "sentry-trace": "T", steering: { idleBehavior: "promptRequired" } },
    });
    expect(await until(() => ended(updates).length === 1)).toBe(true);
    expect(promptTexts(r)).toEqual([["a"]]);
    expect(boundaries(updates).map((u) => u.kind)).toEqual(["turn-started", "turn-ended"]);
  });

  test("Held turn ends on the named steer only", async () => {
    const r = await open(
      { capabilities: { steering: true }, turns: [{ hold: { steer: "ci failed on main" } }] },
      { command: "pi-acp" },
    );
    const updates = await started(r);
    await r.sessions.deliver(S1, { inputId: i1, text: "start" });
    await r.sessions.deliver(S1, { inputId: i2, text: "phase entry" });
    expect(await until(() => r.received("_session/steering").length === 1)).toBe(true);
    // The first steer is answered, so a wrong end would already show; give it event-loop turns.
    for (let i = 0; i < 3; i++) await Bun.sleep(0);
    expect(ended(updates)).toHaveLength(0);
    await r.sessions.deliver(S1, { inputId: i3, text: "ci failed on main" });
    expect(await until(() => ended(updates).length === 1)).toBe(true);
    expect(promptTexts(r)).toHaveLength(1);
    expect(promptTexts(r, "_session/steering")).toEqual([["phase entry"], ["ci failed on main"]]);
  });

  test("Named steer is answered before the turn ends", async () => {
    const r = await open(
      { capabilities: { steering: true }, turns: [{ hold: { steer: "steer-b" } }] },
      { command: "pi-acp" },
    );
    const updates = await started(r);
    await r.sessions.deliver(S1, { inputId: i1, text: "a" });
    expect(await r.sessions.deliver(S1, { inputId: i2, text: "steer-b" })).toEqual({
      ok: true,
      value: "steered",
    });
    expect(await until(() => ended(updates).length === 1)).toBe(true);
    expect(boundaries(updates).map((u) => u.kind)).toEqual(["turn-started", "turn-ended"]);
    expect(promptTexts(r)).toHaveLength(1);
  });

  test("Held turn keeps running when the named steer is not injected", async () => {
    const r = await open(
      {
        capabilities: { steering: true },
        steeringReply: { outcome: "startedNewTurn" },
        turns: [{ hold: { steer: "steer-b" } }],
      },
      { command: "pi-acp" },
    );
    const updates = await started(r);
    await r.sessions.deliver(S1, { inputId: i1, text: "a" });
    await r.sessions.deliver(S1, { inputId: i2, text: "steer-b" });
    expect(await until(() => r.received("_session/steering").length === 1)).toBe(true);
    for (let i = 0; i < 3; i++) await Bun.sleep(0);
    expect(ended(updates)).toHaveLength(0);
    r.finish();
    expect(await until(() => ended(updates).length === 1)).toBe(true);
  });

  test("Steering stays on after an injected answer", async () => {
    const r = await open(
      { capabilities: { steering: true }, turns: [{ hold: true }] },
      { command: "pi-acp" },
    );
    await started(r);
    await r.sessions.deliver(S1, { inputId: i1, text: "a" });
    const later = [
      await r.sessions.deliver(S1, { inputId: i2, text: "b" }),
      await r.sessions.deliver(S1, { inputId: i3, text: "c" }),
    ];
    expect(later).toEqual([
      { ok: true, value: "steered" },
      { ok: true, value: "steered" },
    ]);
    expect(r.received("_session/steering")).toHaveLength(2);
    expect(promptTexts(r)).toEqual([["a"]]);
    r.finish();
    expect(r.logs.some((l) => l.msg.includes("steering unavailable"))).toBe(false);
  });

  test("Agent-started turn is not prompted again", async () => {
    const r = await open(
      {
        capabilities: { steering: true },
        steeringReply: { outcome: "startedNewTurn" },
        turns: [{ hold: true }],
      },
      { command: "pi-acp" },
    );
    const updates = await started(r);
    await r.sessions.deliver(S1, { inputId: i1, text: "a" });
    expect(await r.sessions.deliver(S1, { inputId: i2, text: "b" })).toEqual({
      ok: true,
      value: "steered",
    });
    r.finish();
    expect(await until(() => ended(updates).length === 1)).toBe(true);
    expect(promptTexts(r)).toEqual([["a"]]);
  });

  test("Unknown steering answer holds Inputs", async () => {
    const r = await open(
      {
        capabilities: { steering: true },
        steeringReply: { outcome: "steered" },
        turns: [{ hold: true }, {}],
      },
      { command: "pi-acp" },
    );
    const updates = await started(r);
    await r.sessions.deliver(S1, { inputId: i1, text: "a" });
    await r.sessions.deliver(S1, { inputId: i2, text: "b" });
    await r.sessions.deliver(S1, { inputId: i3, text: "c" });
    expect(r.received("_session/steering")).toHaveLength(1);
    r.finish();
    expect(await until(() => ended(updates).length === 1)).toBe(true);
    expect(promptTexts(r)).toEqual([["a"], ["b", "c"]]);
    expect(r.logs.some((l) => l.msg.includes("steering unavailable"))).toBe(true);
  });

  test("Agent without steering gets the Input at the turn boundary", async () => {
    const r = await open({
      turns: [{ hold: true }, { usage: { inputTokens: 5, outputTokens: 1 } }],
    });
    const updates = await started(r);
    await r.sessions.deliver(S1, { inputId: i1, text: "a" });
    const second = await r.sessions.deliver(S1, { inputId: i2, text: "b" });
    const third = await r.sessions.deliver(S1, { inputId: i3, text: "c" });
    expect([second, third]).toEqual([
      { ok: true, value: "steered" },
      { ok: true, value: "steered" },
    ]);
    expect(r.received("_session/steering")).toEqual([]);
    r.finish({ inputTokens: 10, cachedReadTokens: 4 });
    expect(await until(() => ended(updates).length === 1)).toBe(true);
    expect(promptTexts(r)).toEqual([["a"], ["b", "c"]]);
    expect(boundaries(updates)).toEqual([
      { kind: "turn-started", inputIds: [i1] },
      {
        kind: "turn-ended",
        reason: "completed",
        usage: { input: 15, output: 1, cacheRead: 4, cacheWrite: 0 },
      },
    ]);
  });

  test("codex-acp holds Inputs", async () => {
    const r = await open(
      { capabilities: { steering: true }, turns: [{ hold: true }, {}] },
      { command: "codex-acp" },
    );
    const updates = await started(r);
    await r.sessions.deliver(S1, { inputId: i1, text: "a" });
    await r.sessions.deliver(S1, { inputId: i2, text: "b" });
    r.finish();
    expect(await until(() => ended(updates).length === 1)).toBe(true);
    expect(r.received("_session/steering")).toEqual([]);
    expect(promptTexts(r)).toEqual([["a"], ["b"]]);
  });

  test("Steering error answer holds Inputs", async () => {
    const r = await open(
      {
        capabilities: { steering: true },
        steeringError: -32602,
        turns: [{ hold: true }, {}],
      },
      { command: "pi-acp" },
    );
    const updates = await started(r);
    await r.sessions.deliver(S1, { inputId: i1, text: "a" });
    const steered = await r.sessions.deliver(S1, { inputId: i2, text: "b" });
    await r.sessions.deliver(S1, { inputId: i3, text: "c" });
    expect(steered).toEqual({ ok: true, value: "steered" });
    r.finish();
    expect(await until(() => ended(updates).length === 1)).toBe(true);
    expect(r.received("_session/steering")).toHaveLength(1);
    expect(promptTexts(r)).toEqual([["a"], ["b", "c"]]);
    expect(r.logs.find((l) => l.msg.includes("steering unavailable"))?.fields).toMatchObject({
      code: -32602,
    });
  });

  test("Prompt continues the daemon trace", async () => {
    const r = await open(
      { capabilities: { steering: true }, turns: [{ hold: { steer: "b" } }] },
      {
        command: "pi-acp",
        propagator: { inject: () => ({ "sentry-trace": "T", baggage: "B" }) },
      },
    );
    const updates = await started(r);
    await r.sessions.deliver(S1, { inputId: i1, text: "a" });
    await r.sessions.deliver(S1, { inputId: i2, text: "b" });
    expect(await until(() => ended(updates).length === 1)).toBe(true);
    const meta = { _meta: { "sentry-trace": "T", baggage: "B" } };
    expect(r.received("session/prompt")[0]?.params).toMatchObject(meta);
    expect(r.received("_session/steering")).toHaveLength(1);
    expect(r.received("_session/steering")[0]?.params).toMatchObject(meta);
  });

  test("Telemetry off sends no trace keys", async () => {
    const r = await open({});
    const updates = await started(r);
    await r.sessions.deliver(S1, { inputId: i1, text: "a" });
    expect(await until(() => ended(updates).length === 1)).toBe(true);
    const json = JSON.stringify(r.received("session/prompt")[0]?.params);
    expect(json).not.toContain("sentry-trace");
    expect(json).not.toContain("baggage");
  });

  test("preamble is sent with the first prompt only", async () => {
    const r = await open({});
    const updates = await started(r, "P");
    await r.sessions.deliver(S1, { inputId: i1, text: "a" });
    expect(await until(() => ended(updates).length === 1)).toBe(true);
    await r.sessions.deliver(S1, { inputId: i2, text: "b" });
    expect(await until(() => ended(updates).length === 2)).toBe(true);
    expect(promptTexts(r)).toEqual([["P", "a"], ["b"]]);
  });

  test("held batch failure ends the turn once", async () => {
    const r = await open({
      turns: [{ hold: true }, { error: { code: -32603, message: "boom" } }, {}],
    });
    const updates = await started(r);
    await r.sessions.deliver(S1, { inputId: i1, text: "a" });
    await r.sessions.deliver(S1, { inputId: i2, text: "b" });
    r.finish();
    expect(await until(() => ended(updates).length === 1)).toBe(true);
    await Bun.sleep(50);
    expect(ended(updates)).toEqual([{ kind: "turn-ended", reason: "failed", usage: ZERO_USAGE }]);
    expect(updates.filter((u) => u.kind === "turn-started")).toHaveLength(1);
    // The refused held Input is not lost: it leads the next turn.
    await r.sessions.deliver(S1, { inputId: i3, text: "c" });
    expect(await until(() => ended(updates).length === 2)).toBe(true);
    expect(promptTexts(r)).toEqual([["a"], ["b"], ["b", "c"]]);
  });

  test("Held Input survives an interrupt", async () => {
    const r = await open({ turns: [{ hold: true }, {}] });
    const updates = await started(r);
    await r.sessions.deliver(S1, { inputId: i1, text: "a" });
    await r.sessions.deliver(S1, { inputId: i2, text: "b" });
    expect((await r.sessions.interrupt(S1)).ok).toBe(true);
    expect(await until(() => ended(updates).length === 1)).toBe(true);
    expect(ended(updates)[0]).toMatchObject({ reason: "interrupted" });
    expect(await r.sessions.state(S1)).toEqual({ ok: true, value: "idle" });
    await r.sessions.deliver(S1, { inputId: i3, text: "c" });
    expect(await until(() => ended(updates).length === 2)).toBe(true);
    expect(promptTexts(r)).toEqual([["a"], ["b", "c"]]);
    expect(updates.filter((u) => u.kind === "turn-started").at(-1)).toEqual({
      kind: "turn-started",
      inputIds: [i2, i3],
    });
  });

  test("Agent process dies", async () => {
    const r = await open({ turns: [{ exit: 3 }] });
    const updates = await started(r);
    await r.sessions.deliver(S1, { inputId: i1, text: "a" });
    expect(await until(() => updates.some((u) => u.kind === "exited"))).toBe(true);
    const tail = updates.filter((u) => u.kind === "turn-ended" || u.kind === "exited");
    expect(tail).toEqual([
      { kind: "turn-ended", reason: "failed", usage: ZERO_USAGE },
      { kind: "exited", code: 3 },
    ]);
    const after = await r.sessions.deliver(S1, { inputId: i2, text: "b" });
    expect(!after.ok && after.error.code).toBe("closed");
  });

  test("agent updates become messages and tool calls", async () => {
    const r = await open({
      turns: [
        {
          messages: ["hel", "lo"],
          tools: [
            { id: "t1", title: "Read a", status: "completed" },
            { id: "t2", title: "Run", status: "failed" },
          ],
          stopReason: "max_tokens",
        },
      ],
    });
    const updates = await started(r);
    await r.sessions.deliver(S1, { inputId: i1, text: "a" });
    expect(await until(() => ended(updates).length === 1)).toBe(true);
    expect(updates.filter((u) => u.kind !== "turn-started")).toEqual([
      { kind: "message", text: "hel" },
      { kind: "message", text: "lo" },
      { kind: "tool-call", name: "Read a", status: "started" },
      { kind: "tool-call", name: "Read a", status: "completed" },
      { kind: "tool-call", name: "Run", status: "started" },
      { kind: "tool-call", name: "Run", status: "failed" },
      { kind: "warning", message: "turn stopped: max_tokens" },
      { kind: "turn-ended", reason: "completed", usage: ZERO_USAGE },
    ]);
  });

  test("Tool arguments, raw output and locations leave no trace in updates", async () => {
    const r = await open({
      turns: [{ tools: [{ id: "t1", title: "Run", status: "failed" }] }],
    });
    const updates = await started(r);
    await r.sessions.deliver(S1, { inputId: i1, text: "a" });
    expect(await until(() => ended(updates).length === 1)).toBe(true);
    expect(updates).toContainEqual({ kind: "tool-call", name: "Run", status: "failed" });
    expect(JSON.stringify(updates)).not.toContain("tool-data-marker");
  });

  test("pi usage is read from its metadata", async () => {
    const piUsage = {
      inputTokens: 150,
      outputTokens: 30,
      cachedReadTokens: 120,
      cachedWriteTokens: 5,
    };
    const r = await open(
      { turns: [{ piUsage, usage: { inputTokens: 1 } }] },
      { command: "pi-acp" },
    );
    const updates = await started(r);
    await r.sessions.deliver(S1, { inputId: i1, text: "a" });
    expect(await until(() => ended(updates).length === 1)).toBe(true);
    expect(ended(updates)[0]).toMatchObject({
      usage: { input: 150, output: 30, cacheRead: 120, cacheWrite: 5 },
    });
  });
});

describe("fake agent: finish ahead of the prompt", () => {
  test("a finish read before any prompt ends the next held prompt", async () => {
    const r = await open({ turns: [{}, { hold: true }] });
    const updates = await started(r);
    r.finish({ inputTokens: 7 });
    expect(await until(() => r.received("control/finish").length === 1)).toBe(true);
    // The first prompt is not held, so it leaves the finish for the second.
    await r.sessions.deliver(S1, { inputId: i1, text: "a" });
    expect(await until(() => ended(updates).length === 1)).toBe(true);
    await r.sessions.deliver(S1, { inputId: i2, text: "b" });
    expect(await until(() => ended(updates).length === 2)).toBe(true);
    expect(ended(updates)).toEqual([
      { kind: "turn-ended", reason: "completed", usage: ZERO_USAGE },
      { kind: "turn-ended", reason: "completed", usage: { ...ZERO_USAGE, input: 7 } },
    ]);
  });

  test("two finishes at once end two held prompts in order", async () => {
    const r = await open({ turns: [{ hold: true }, { hold: true }] });
    const updates = await started(r);
    await r.sessions.deliver(S1, { inputId: i1, text: "a" });
    expect(await until(() => promptTexts(r).length === 1)).toBe(true);
    r.finish({ inputTokens: 1 });
    r.finish({ inputTokens: 2 });
    expect(await until(() => ended(updates).length === 1)).toBe(true);
    expect(await until(() => r.received("control/finish").length === 2)).toBe(true);
    await r.sessions.deliver(S1, { inputId: i2, text: "b" });
    expect(await until(() => ended(updates).length === 2)).toBe(true);
    expect(ended(updates).map((u) => u.usage.input)).toEqual([1, 2]);
  });
});

/** Scripted IO: prompts wait for `answer()`; steering answers come from `steerWith`. */
function scripted() {
  const prompts: string[][] = [];
  const steers: string[][] = [];
  const pending: ((a: PromptAnswer) => void)[] = [];
  let steerWith: () => Promise<SteeringOutcome> = async () => "steered";
  const io: TurnIo = {
    prompt: (blocks) => {
      prompts.push([...blocks]);
      return new Promise((resolve) => pending.push(resolve));
    },
    steer: (blocks) => {
      steers.push([...blocks]);
      return steerWith();
    },
    cancel: async () => {},
  };
  return {
    io,
    prompts,
    steers,
    answer(stopReason = "end_turn") {
      pending.shift()?.({ stopReason, response: { stopReason } });
    },
    set steer(f: () => Promise<SteeringOutcome>) {
      steerWith = f;
    },
  };
}

function turnsWith(s: ReturnType<typeof scripted>, steering: boolean) {
  const updates: SessionUpdate[] = [];
  const lost: unknown[] = [];
  const turns = new SessionTurns({
    io: s.io,
    steering,
    usageSource: "usage",
    preamble: undefined,
    emit: (u) => updates.push(u),
    onSteeringLost: (e) => lost.push(e),
    onPromptFailed: () => {},
  });
  return { turns, updates, lost };
}

describe("SessionTurns", () => {
  test("a prompt-required answer starts a turn with the Input", async () => {
    const s = scripted();
    const { turns, updates } = turnsWith(s, true);
    await turns.deliver({ inputId: i1, text: "a" });
    // The prompt returns while the steering request is in flight.
    s.steer = async () => {
      s.answer();
      await Bun.sleep(0);
      return "prompt-required";
    };
    expect(await turns.deliver({ inputId: i2, text: "b" })).toBe("started");
    expect(s.prompts).toEqual([["a"], ["b"]]);
    expect(updates.filter((u) => u.kind === "turn-started")).toHaveLength(2);
  });

  test("a steering error switches the session to holding", async () => {
    const s = scripted();
    const { turns, lost } = turnsWith(s, true);
    await turns.deliver({ inputId: i1, text: "a" });
    s.steer = () => Promise.reject(new Error("-32601"));
    expect(await turns.deliver({ inputId: i2, text: "b" })).toBe("steered");
    expect(await turns.deliver({ inputId: i3, text: "c" })).toBe("steered");
    expect(s.steers).toEqual([["b"]]);
    expect(lost).toHaveLength(1);
    s.answer();
    expect(await until(() => s.prompts.length === 2)).toBe(true);
    expect(s.prompts[1]).toEqual(["b", "c"]);
  });

  test("a repeated Input id returns its first result and sends nothing", async () => {
    const s = scripted();
    const { turns } = turnsWith(s, false);
    expect(await turns.deliver({ inputId: i1, text: "a" })).toBe("started");
    expect(await turns.deliver({ inputId: i1, text: "a" })).toBe("started");
    expect(s.prompts).toEqual([["a"]]);
  });

  test("close ends a running turn interrupted and later answers emit nothing", async () => {
    const s = scripted();
    const { turns, updates } = turnsWith(s, false);
    await turns.deliver({ inputId: i1, text: "a" });
    turns.close();
    s.answer();
    await Bun.sleep(0);
    expect(updates.filter((u) => u.kind === "turn-ended")).toEqual([
      { kind: "turn-ended", reason: "interrupted", usage: ZERO_USAGE },
    ]);
    expect(turns.state()).toBe("closed");
  });

  test("refusal ends the turn failed", async () => {
    const s = scripted();
    const { turns, updates } = turnsWith(s, false);
    await turns.deliver({ inputId: i1, text: "a" });
    s.answer("refusal");
    expect(await until(() => updates.some((u) => u.kind === "turn-ended"))).toBe(true);
    expect(v.is(v.object({ reason: v.literal("failed") }), updates.at(-1))).toBe(true);
  });
  test("a started-new-turn answer during a running prompt is steered once", async () => {
    const s = scripted();
    const { turns, updates } = turnsWith(s, true);
    await turns.deliver({ inputId: i1, text: "a" });
    s.steer = async () => "started-new-turn";
    expect(await turns.deliver({ inputId: i2, text: "b" })).toBe("steered");
    s.answer();
    expect(await until(() => updates.some((u) => u.kind === "turn-ended"))).toBe(true);
    expect(s.prompts).toEqual([["a"]]);
    expect(updates.filter((u) => u.kind === "turn-started")).toHaveLength(1);
    expect(updates.filter((u) => u.kind === "turn-ended")).toHaveLength(1);
    expect(await turns.deliver({ inputId: i2, text: "b" })).toBe("steered");
    expect(s.steers).toHaveLength(1);
  });

  test("a started-new-turn answer after the prompt returned warns and starts no turn", async () => {
    const s = scripted();
    const { turns, updates } = turnsWith(s, true);
    await turns.deliver({ inputId: i1, text: "a" });
    s.steer = async () => {
      s.answer();
      await Bun.sleep(0);
      return "started-new-turn";
    };
    expect(await turns.deliver({ inputId: i2, text: "b" })).toBe("steered");
    expect(updates.filter((u) => u.kind === "warning")).toHaveLength(1);
    expect(updates.filter((u) => u.kind === "turn-started")).toHaveLength(1);
    expect(updates.filter((u) => u.kind === "turn-ended")).toHaveLength(1);
    expect(s.prompts).toEqual([["a"]]);
    expect(turns.state()).toBe("idle");
  });

  test("a prompt-required answer during a running prompt holds the Input", async () => {
    const s = scripted();
    const { turns, updates } = turnsWith(s, true);
    await turns.deliver({ inputId: i1, text: "a" });
    s.steer = async () => "prompt-required";
    expect(await turns.deliver({ inputId: i2, text: "b" })).toBe("steered");
    s.answer();
    expect(await until(() => s.prompts.length === 2)).toBe(true);
    expect(s.prompts).toEqual([["a"], ["b"]]);
    s.answer();
    expect(await until(() => updates.some((u) => u.kind === "turn-ended"))).toBe(true);
    expect(updates.filter((u) => u.kind === "turn-started")).toHaveLength(1);
    expect(updates.filter((u) => u.kind === "turn-ended")).toHaveLength(1);
  });

  for (const outcome of ["prompt-required", "started-new-turn"] as const) {
    test(`steering stays on after a ${outcome} answer`, async () => {
      const s = scripted();
      const { turns } = turnsWith(s, true);
      await turns.deliver({ inputId: i1, text: "a" });
      s.steer = async () => outcome;
      await turns.deliver({ inputId: i2, text: "b" });
      // Drain the turn: prompt-required holds b for one more prompt; started-new-turn ends at once.
      for (let n = 0; n < 2 && turns.state() === "running"; n++) {
        s.answer();
        await Bun.sleep(0);
      }
      expect(turns.state()).toBe("idle");
      expect(await turns.deliver({ inputId: i3, text: "c" })).toBe("started");
      expect(await turns.deliver({ inputId: idOf("input", "i4"), text: "d" })).toBe("steered");
      expect(s.steers).toHaveLength(2);
    });
  }

  test("closed while a started-new-turn steer is in flight is refused without a warning", async () => {
    const s = scripted();
    const { turns, updates } = turnsWith(s, true);
    await turns.deliver({ inputId: i1, text: "a" });
    s.steer = async () => {
      turns.close();
      return "started-new-turn";
    };
    await expect(turns.deliver({ inputId: i2, text: "b" })).rejects.toThrow("session is closed");
    expect(updates.some((u) => u.kind === "warning")).toBe(false);
    expect(s.prompts).toEqual([["a"]]);
  });
});

describe("SessionTurns after an interrupt", () => {
  const endings = (updates: readonly SessionUpdate[]) => ended(updates).map((u) => u.reason);

  /** A running turn with a steering request the agent has not answered yet. */
  async function steering(first: InputId, second: InputId) {
    const s = scripted();
    const t = turnsWith(s, true);
    await t.turns.deliver({ inputId: first, text: "a" });
    const answer = Promise.withResolvers<SteeringOutcome>();
    s.steer = () => answer.promise;
    const pending = t.turns.deliver({ inputId: second, text: "b" });
    return { s, ...t, answer, pending };
  }

  test("Agent finishes as the cancel arrives", async () => {
    const s = scripted();
    const { turns, updates } = turnsWith(s, false);
    await turns.deliver({ inputId: i1, text: "a" });
    await turns.deliver({ inputId: i2, text: "b" });
    await turns.interrupt();
    s.answer("end_turn");
    expect(await until(() => turns.state() === "idle")).toBe(true);
    expect(endings(updates)).toEqual(["interrupted"]);
    expect(s.prompts).toEqual([["a"]]);
    expect(await turns.deliver({ inputId: i3, text: "c" })).toBe("started");
    expect(s.prompts).toEqual([["a"], ["b", "c"]]);
  });

  test("Late steering answer", async () => {
    const { s, turns, updates, answer, pending } = await steering(i1, i2);
    await turns.interrupt();
    s.answer("cancelled");
    expect(await until(() => turns.state() === "idle")).toBe(true);
    answer.resolve("prompt-required");
    expect(await pending).toBe("steered");
    expect(turns.state()).toBe("idle");
    expect(s.prompts).toEqual([["a"]]);
    expect(await turns.deliver({ inputId: i3, text: "c" })).toBe("started");
    expect(s.prompts).toEqual([["a"], ["b", "c"]]);
    expect(endings(updates)).toEqual(["interrupted"]);
  });

  test("a steering answer later than the next turn starts no turn", async () => {
    const { s, turns, answer, pending } = await steering(i1, i2);
    await turns.interrupt();
    s.answer("cancelled");
    expect(await until(() => turns.state() === "idle")).toBe(true);
    await turns.deliver({ inputId: i3, text: "c" });
    s.answer();
    expect(await until(() => turns.state() === "idle")).toBe(true);
    answer.resolve("prompt-required");
    expect(await pending).toBe("steered");
    expect(s.prompts).toEqual([["a"], ["c"]]);
    await turns.deliver({ inputId: idOf("input", "i4"), text: "d" });
    expect(s.prompts.at(-1)).toEqual(["b", "d"]);
  });

  test("a late steering error starts no turn", async () => {
    const { s, turns, answer, pending } = await steering(i1, i2);
    await turns.interrupt();
    s.answer("cancelled");
    expect(await until(() => turns.state() === "idle")).toBe(true);
    answer.reject(new Error("-32602"));
    expect(await pending).toBe("steered");
    expect(turns.state()).toBe("idle");
    expect(s.prompts).toEqual([["a"]]);
  });

  test("a steering answer before the interrupted prompt returns continues nothing", async () => {
    const { s, turns, updates, answer, pending } = await steering(i1, i2);
    await turns.interrupt();
    answer.resolve("prompt-required");
    expect(await pending).toBe("steered");
    s.answer("end_turn");
    expect(await until(() => turns.state() === "idle")).toBe(true);
    expect(s.prompts).toEqual([["a"]]);
    expect(endings(updates)).toEqual(["interrupted"]);
  });

  test("Late injected answer", async () => {
    const { s, turns, answer, pending } = await steering(i1, i2);
    await turns.interrupt();
    s.answer("cancelled");
    expect(await until(() => turns.state() === "idle")).toBe(true);
    answer.resolve("steered");
    expect(await pending).toBe("steered");
    expect(await turns.deliver({ inputId: i3, text: "c" })).toBe("started");
    expect(s.prompts).toEqual([["a"], ["c"]]);
  });

  test("Instruction during the ending turn", async () => {
    const s = scripted();
    const { turns, updates } = turnsWith(s, true);
    await turns.deliver({ inputId: i1, text: "a" });
    await turns.interrupt();
    // Not offered to the cancelled turn, where the agent could take and drop it.
    expect(await turns.deliver({ inputId: i2, text: "b" })).toBe("steered");
    expect(s.steers).toEqual([]);
    s.answer("cancelled");
    expect(await until(() => turns.state() === "idle")).toBe(true);
    expect(endings(updates)).toEqual(["interrupted"]);
    await turns.deliver({ inputId: i3, text: "c" });
    expect(s.prompts).toEqual([["a"], ["b", "c"]]);
    s.answer();
    expect(await until(() => endings(updates).length === 2)).toBe(true);
    expect(endings(updates)[1]).toBe("completed");
  });

  test("a steering answer after a failed cancel still starts a turn", async () => {
    const { s, turns, answer, pending } = await steering(i1, i2);
    s.io.cancel = () => Promise.reject(new Error("pipe closed"));
    await expect(turns.interrupt()).rejects.toThrow("pipe closed");
    s.answer();
    expect(await until(() => turns.state() === "idle")).toBe(true);
    answer.resolve("prompt-required");
    expect(await pending).toBe("started");
    expect(s.prompts).toEqual([["a"], ["b"]]);
  });

  test("a failed second cancel keeps the first", async () => {
    const s = scripted();
    const { turns, updates } = turnsWith(s, false);
    await turns.deliver({ inputId: i1, text: "a" });
    await turns.interrupt();
    s.io.cancel = () => Promise.reject(new Error("pipe closed"));
    await expect(turns.interrupt()).rejects.toThrow("pipe closed");
    s.answer("end_turn");
    expect(await until(() => turns.state() === "idle")).toBe(true);
    expect(endings(updates)).toEqual(["interrupted"]);
  });

  test("two cancels that both fail leave the turn as it was", async () => {
    const s = scripted();
    const { turns, updates } = turnsWith(s, false);
    await turns.deliver({ inputId: i1, text: "a" });
    s.io.cancel = () => Promise.reject(new Error("pipe closed"));
    const both = await Promise.allSettled([turns.interrupt(), turns.interrupt()]);
    expect(both.map((r) => r.status)).toEqual(["rejected", "rejected"]);
    s.answer();
    expect(await until(() => turns.state() === "idle")).toBe(true);
    expect(endings(updates)).toEqual(["completed"]);
  });

  test("a cancel that fails leaves the turn as it was", async () => {
    const s = scripted();
    const { turns, updates } = turnsWith(s, false);
    await turns.deliver({ inputId: i1, text: "a" });
    await turns.deliver({ inputId: i2, text: "b" });
    s.io.cancel = () => Promise.reject(new Error("pipe closed"));
    await expect(turns.interrupt()).rejects.toThrow("pipe closed");
    s.answer();
    expect(await until(() => s.prompts.length === 2)).toBe(true);
    expect(s.prompts[1]).toEqual(["b"]);
    s.answer();
    expect(await until(() => turns.state() === "idle")).toBe(true);
    expect(endings(updates)).toEqual(["completed"]);
  });
});

describe("failed prompts", () => {
  test("a prompt error yields one warning naming its code, then turn-ended failed", async () => {
    const r = await open({ turns: [{ error: { code: -32603, message: "secret body" } }] });
    const updates = await started(r);
    await r.sessions.deliver(S1, { inputId: i1, text: "a" });
    expect(await until(() => ended(updates).length === 1)).toBe(true);
    expect(updates.slice(-2)).toEqual([
      { kind: "warning", message: "prompt failed with error -32603" },
      { kind: "turn-ended", reason: "failed", usage: ZERO_USAGE },
    ]);
    expect(JSON.stringify(updates)).not.toContain("secret body");
  });
});

describe("delivery racing a close", () => {
  test("an Input whose steering answer arrives after close is refused, not held", async () => {
    const s = scripted();
    const { turns } = turnsWith(s, true);
    await turns.deliver({ inputId: i1, text: "a" });
    let answerSteer: (a: "steered") => void = () => {};
    s.steer = () => new Promise((resolve) => (answerSteer = resolve));
    const pending = turns.deliver({ inputId: i2, text: "b" });
    turns.close();
    answerSteer("steered");
    await expect(pending).rejects.toThrow("session is closed");
    expect(s.prompts).toEqual([["a"]]);
  });
});

describe("ACP adapter: tool call detail", () => {
  const text = (t: string) => ({ type: "content", content: { type: "text", text: t } }) as const;
  const diff = { type: "diff", path: "/w/a.ts", oldText: "one", newText: "two" } as const;

  const toolUpdates = async (tool: Record<string, unknown>) => {
    const r = await open({
      turns: [{ tools: [{ id: "t1", title: "Edit a.ts", status: "completed", ...tool }] }],
    });
    const updates = await started(r);
    await r.sessions.deliver(S1, { inputId: i1, text: "go" });
    expect(await until(() => ended(updates).length === 1)).toBe(true);
    return updates.filter((u) => u.kind === "tool-call");
  };

  test("Diff and output are mapped", async () => {
    expect(await toolUpdates({ progress: [diff, text("wrote 3 lines")] })).toStrictEqual([
      { kind: "tool-call", name: "Edit a.ts", status: "started" },
      {
        kind: "tool-call",
        name: "Edit a.ts",
        status: "completed",
        diffs: [{ path: "/w/a.ts", oldText: "one", newText: "two" }],
        output: "wrote 3 lines",
      },
    ]);
  });

  test("Failed call reports no diff", async () => {
    const got = await toolUpdates({
      status: "failed",
      content: [diff],
      result: [text("no match")],
    });
    expect(got.at(-1)).toStrictEqual({
      kind: "tool-call",
      name: "Edit a.ts",
      status: "failed",
      output: "no match",
    });
  });

  test("An empty text does not replace earlier output", async () => {
    const got = await toolUpdates({ content: [text("kept")], result: [text("")] });
    expect(got.at(-1)).toMatchObject({ status: "completed", output: "kept" });
  });

  test("The latest content of each sort wins, a created file has no old text", async () => {
    const created = { type: "diff", path: "/w/b.ts", oldText: null, newText: "new" } as const;
    const got = await toolUpdates({
      content: [diff, text("first")],
      progress: [created],
      result: [text("a"), text("b")],
    });
    expect(got.at(-1)).toStrictEqual({
      kind: "tool-call",
      name: "Edit a.ts",
      status: "completed",
      diffs: [{ path: "/w/b.ts", newText: "new" }],
      output: "a\nb",
    });
  });
});
