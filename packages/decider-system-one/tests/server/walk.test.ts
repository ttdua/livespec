import { expect, test } from "bun:test";
import {
  idOf,
  type Async,
  type DeciderErrorCode,
  type SessionDecisionRequest,
} from "@livespec/contracts";
import { ScriptedDecider } from "@livespec/contracts/fakes";
import type { DeciderEntry } from "../../src/domain/entry.ts";
import { startOrder } from "../../src/domain/start-order.ts";
import { walk } from "../../src/server/walk.ts";

const OFFERED = { agentId: idOf("agent", "agent-a"), modelId: "model-offered" };

function entry(id: string, position: number, enabled = true): DeciderEntry {
  return {
    id,
    url: "https://decider.example.test/v1",
    model: "model-offered",
    keyEnv: "DECIDER_KEY",
    timeoutMs: 1000,
    enabled,
    position,
  };
}

const request: SessionDecisionRequest = {
  requestId: "req-1",
  role: "orchestrator",
  needs: [],
  mode: "standard",
  frontierAllowed: false,
  attempt: 1,
  triedModels: [],
  candidates: [{ model: OFFERED, tier: "broad", scores: {} }],
  offeredEfforts: ["low", "high"],
  offeredTiers: ["basic", "broad", "deep"],
};

const answer = {
  model: { agentId: "agent-a", modelId: "model-offered" },
  effort: "high",
  reason: "ok",
};

/** Builds an `ask` that routes each entry to its own arranged decider and records the asks. */
function harness(deciders: Record<string, ScriptedDecider>) {
  const asked: string[] = [];
  const ask = (e: DeciderEntry): Async<string, DeciderErrorCode> => {
    asked.push(e.id);
    const decider = deciders[e.id];
    if (decider === undefined) throw new Error(`no decider arranged for ${e.id}`);
    return decider
      .decideSession(request)
      .then((r) => (r.ok ? { ok: true, value: r.value.reason } : r));
  };
  return { ask, asked };
}

test("timeout then answer gives the second entry and failed [A]", async () => {
  const a = new ScriptedDecider();
  a.stallNext("session");
  const b = new ScriptedDecider();
  b.answerNext("session", answer);
  const { ask, asked } = harness({ A: a, B: b });

  const result = await walk(
    startOrder([entry("A", 0), entry("B", 1)], "ordered", undefined, () => 0).order,
    ask,
  );

  expect(result).toEqual({ entry: "B", value: "ok", failed: ["A"] });
  expect(asked).toEqual(["A", "B"]);
});

test("an unoffered model counts as failed and the next entry answers", async () => {
  const a = new ScriptedDecider();
  a.answerNext("session", { ...answer, model: { agentId: "agent-a", modelId: "model-unoffered" } });
  const b = new ScriptedDecider();
  b.answerNext("session", answer);
  const { ask } = harness({ A: a, B: b });

  const result = await walk(
    startOrder([entry("A", 0), entry("B", 1)], "ordered", undefined, () => 0).order,
    ask,
  );

  expect(result).toEqual({ entry: "B", value: "ok", failed: ["A"] });
});

test("every entry failing returns no value and failed in order", async () => {
  const a = new ScriptedDecider();
  a.stallNext("session");
  const b = new ScriptedDecider();
  b.failNext("session", "unavailable");
  const { ask } = harness({ A: a, B: b });

  const result = await walk(
    startOrder([entry("A", 0), entry("B", 1)], "ordered", undefined, () => 0).order,
    ask,
  );

  expect(result).toEqual({ failed: ["A", "B"] });
});

test("a disabled entry is never asked", async () => {
  const a = new ScriptedDecider();
  a.failNext("session", "unavailable");
  const c = new ScriptedDecider();
  c.answerNext("session", answer);
  const b = new ScriptedDecider();
  const { ask, asked } = harness({ A: a, B: b, C: c });

  const entries = [entry("A", 0), entry("B", 1, false), entry("C", 2)];
  const result = await walk(startOrder(entries, "ordered", undefined, () => 0).order, ask);

  expect(asked).toEqual(["A", "C"]);
  expect(b.requests).toEqual([]);
  expect(result).toEqual({ entry: "C", value: "ok", failed: ["A"] });
});

test("an empty order asks nobody and returns no value", async () => {
  const { ask, asked } = harness({});
  const result = await walk([], ask);
  expect(asked).toEqual([]);
  expect(result).toEqual({ failed: [] });
});

test("stops at the first ok and never asks the later entries", async () => {
  const a = new ScriptedDecider();
  a.answerNext("session", answer);
  const b = new ScriptedDecider();
  const { ask, asked } = harness({ A: a, B: b });

  const result = await walk(
    startOrder([entry("A", 0), entry("B", 1)], "ordered", undefined, () => 0).order,
    ask,
  );

  expect(asked).toEqual(["A"]);
  expect(result).toEqual({ entry: "A", value: "ok", failed: [] });
});
