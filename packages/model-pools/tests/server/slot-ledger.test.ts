import { describe, expect, test } from "bun:test";
import { idOf, type AgentId, type ModelRef, type SessionRole } from "@livespec/contracts";
import {
  createSlotLedger,
  type SlotPurpose,
  type SlotRequest,
} from "../../src/server/slot-ledger.ts";

const agent = (s: string) => idOf("agent", s);
const model = (a: string, m: string): ModelRef => ({ agentId: agent(a), modelId: m });

function setup(init?: {
  agents?: Record<string, number>;
  models?: Record<string, number>;
  total?: number;
  shaping?: number;
}) {
  const cfg: {
    agents: Record<string, number>;
    models: Record<string, number>;
    total: number;
    shaping: number;
  } = {
    agents: { pi: 10, "claude-code": 10, ...init?.agents },
    models: { ...init?.models },
    total: init?.total ?? 10,
    shaping: init?.shaping ?? 10,
  };
  const ledger = createSlotLedger({
    limits: async () => ({ totalSessions: cfg.total, shapingSessions: cfg.shaping }),
    agentLimit: async (id: AgentId) => cfg.agents[id],
    modelLimit: async (ref) => cfg.models[`${ref.agentId}/${ref.modelId}`],
  });
  let n = 0;
  const req = (
    m: ModelRef,
    o: { role?: SessionRole; purpose?: SlotPurpose; id?: string } = {},
  ): SlotRequest => ({
    sessionId: idOf("session", o.id ?? `s${++n}`),
    model: m,
    role: o.role ?? "main",
    purpose: o.purpose ?? "work",
  });
  const limitOf = (r: Awaited<ReturnType<typeof ledger.acquire>>) =>
    r.ok ? undefined : r.error.details?.["limit"];
  return { cfg, ledger, req, limitOf };
}

describe("slot ledger", () => {
  test("Agent limit is enforced", async () => {
    const { ledger, req, limitOf } = setup({ agents: { "claude-code": 2 } });
    const m = model("claude-code", "a");
    expect((await ledger.acquire(req(m))).ok).toBe(true);
    expect((await ledger.acquire(req(m))).ok).toBe(true);
    expect(limitOf(await ledger.acquire(req(m)))).toBe("agent");
  });

  test("Model limit is enforced", async () => {
    const { ledger, req, limitOf } = setup({
      agents: { pi: 6 },
      models: { "pi/openai/sol-6.2": 3 },
    });
    const m = model("pi", "openai/sol-6.2");
    for (let i = 0; i < 3; i++) expect((await ledger.acquire(req(m))).ok).toBe(true);
    const fourth = await ledger.acquire(req(m));
    expect(fourth.ok ? undefined : fourth.error.code).toBe("no-free-slot");
    expect(limitOf(fourth)).toBe("model");
    expect((await ledger.acquire(req(model("pi", "other")))).ok).toBe(true);
  });

  test("Release frees the slot", async () => {
    const { ledger, req, limitOf } = setup({ agents: { pi: 1 } });
    const first = req(model("pi", "a"));
    await ledger.acquire(first);
    expect(limitOf(await ledger.acquire(req(model("pi", "a"))))).toBe("agent");
    ledger.release(first.sessionId);
    ledger.release(first.sessionId);
    expect((await ledger.acquire(req(model("pi", "a")))).ok).toBe(true);
  });

  test("Total limit", async () => {
    const { ledger, req, limitOf } = setup({ total: 2 });
    await ledger.acquire(req(model("pi", "a")));
    await ledger.acquire(req(model("pi", "a")));
    expect(limitOf(await ledger.acquire(req(model("pi", "a"))))).toBe("total");
  });

  test("User-wake reserve", async () => {
    const { ledger, req, limitOf } = setup({ total: 2 });
    await ledger.acquire(req(model("pi", "a")));
    await ledger.acquire(req(model("pi", "a")));
    expect((await ledger.acquire(req(model("pi", "a"), { purpose: "user-wake" }))).ok).toBe(true);
    expect(limitOf(await ledger.acquire(req(model("pi", "a"), { purpose: "user-wake" })))).toBe(
      "total",
    );
  });

  test("user-wake bypasses no other limit", async () => {
    const { ledger, req, limitOf } = setup({ agents: { pi: 1 } });
    await ledger.acquire(req(model("pi", "a")));
    expect(limitOf(await ledger.acquire(req(model("pi", "a"), { purpose: "user-wake" })))).toBe(
      "agent",
    );
  });

  test("First full limit is named", async () => {
    const { ledger, req, limitOf } = setup({ agents: { pi: 1 }, total: 1 });
    await ledger.acquire(req(model("pi", "a")));
    expect(limitOf(await ledger.acquire(req(model("pi", "a"))))).toBe("agent");
  });

  test("Unknown agent is refused naming agent", async () => {
    const { ledger, req, limitOf } = setup();
    expect(limitOf(await ledger.acquire(req(model("ghost", "a"))))).toBe("agent");
  });

  test("Shaping limit", async () => {
    const { ledger, req, limitOf } = setup({ shaping: 1 });
    await ledger.acquire(req(model("pi", "a"), { role: "shaping" }));
    expect(limitOf(await ledger.acquire(req(model("pi", "a"), { role: "shaping" })))).toBe(
      "shaping",
    );
    expect((await ledger.acquire(req(model("pi", "a"), { role: "main" }))).ok).toBe(true);
  });

  test("Acquire is idempotent per session", async () => {
    const { ledger, req } = setup();
    const r = req(model("pi", "a"));
    const a = await ledger.acquire(r);
    const b = await ledger.acquire(r);
    expect(a.ok && b.ok).toBe(true);
    expect(ledger.held()).toHaveLength(1);
  });

  test("Orchestrator role is refused", async () => {
    const { ledger, req } = setup();
    const r = await ledger.acquire(req(model("pi", "a"), { role: "orchestrator" }));
    expect(r.ok ? undefined : r.error.code).toBe("invalid-role");
    expect(ledger.held()).toHaveLength(0);
  });

  test("wouldFit holds no slot", async () => {
    const { ledger } = setup({ agents: { pi: 1 } });
    const q = { model: model("pi", "a"), role: "main", purpose: "work" } as const;
    expect(await ledger.wouldFit(q)).toBe(true);
    expect(ledger.held()).toHaveLength(0);
    expect(await ledger.wouldFit({ ...q, role: "orchestrator" })).toBe(false);
  });

  test("limits lowered below held slots", async () => {
    const { cfg, ledger, req, limitOf } = setup();
    const held = req(model("pi", "a"));
    await ledger.acquire(held);
    await ledger.acquire(req(model("pi", "a")));
    await ledger.acquire(req(model("pi", "a")));
    cfg.total = 1;
    expect(limitOf(await ledger.acquire(req(model("pi", "a"))))).toBe("total");
    expect((await ledger.acquire(held)).ok).toBe(true);
    expect(ledger.held()).toHaveLength(3);
  });

  test("concurrent acquires do not overbook", async () => {
    const { ledger, req } = setup({ agents: { pi: 1 } });
    const results = await Promise.all([
      ledger.acquire(req(model("pi", "a"))),
      ledger.acquire(req(model("pi", "a"))),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
  });

  test("model limit is named before shaping", async () => {
    const { ledger, req, limitOf } = setup({ models: { "pi/a": 1 }, shaping: 1 });
    await ledger.acquire(req(model("pi", "a"), { role: "shaping" }));
    expect(limitOf(await ledger.acquire(req(model("pi", "a"), { role: "shaping" })))).toBe("model");
  });

  test("shaping limit is named before total", async () => {
    const { ledger, req, limitOf } = setup({ shaping: 1, total: 1 });
    await ledger.acquire(req(model("pi", "a"), { role: "shaping" }));
    expect(limitOf(await ledger.acquire(req(model("pi", "a"), { role: "shaping" })))).toBe(
      "shaping",
    );
  });

  test("a rejecting dependency fails that acquire and the chain recovers", async () => {
    let calls = 0;
    const ledger = createSlotLedger({
      limits: async () => ({ totalSessions: 5, shapingSessions: 5 }),
      agentLimit: async () => {
        if (++calls === 1) throw new Error("repo down");
        return 5;
      },
      modelLimit: async () => undefined,
    });
    const r = (id: string): SlotRequest => ({
      sessionId: idOf("session", id),
      model: model("pi", "a"),
      role: "main",
      purpose: "work",
    });
    await expect(ledger.acquire(r("s1"))).rejects.toThrow("repo down");
    expect((await ledger.acquire(r("s2"))).ok).toBe(true);
    expect(ledger.held()).toHaveLength(1);
  });
});
