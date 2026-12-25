import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import type { WorkerAgent } from "@livespec/model-pools";
import { createFixtureCatalog } from "../../../apps/web/src/lib/features/dev-fixture/server/fixture-catalog.ts";
import { createFixtureProbe } from "../../../apps/web/src/lib/features/dev-fixture/server/fixture-probe.ts";

const agentOf = (id: string, command: string): WorkerAgent => ({
  id: idOf("agent", id),
  command,
  args: [],
  skillDelivery: "flag",
  sessionLimit: 1,
  enabled: true,
});

const PI_MODELS = [
  { id: "model-a", thinkingLevels: ["off", "low", "high", "xhigh"] },
  { id: "model-b", thinkingLevels: ["low", "medium"] },
];

async function answerOf(probe: ReturnType<typeof createFixtureProbe>, agent: WorkerAgent) {
  const checked = await probe.probe.check(agent);
  return checked.ok
    ? checked.value.models
    : { code: checked.error.code, message: checked.error.message };
}

const cannotStart = (command: string) => ({
  code: "start-failed" as const,
  message: `cannot start ${command}`,
});

describe("fixture probe", () => {
  test("pi-acp offers model-a and model-b with their thinking levels", async () => {
    const probe = createFixtureProbe();
    expect(await answerOf(probe, agentOf("pi", "pi-acp"))).toEqual(PI_MODELS);
  });

  test("broken-acp and an unknown command cannot start", async () => {
    const probe = createFixtureProbe();
    expect(await answerOf(probe, agentOf("broken", "broken-acp"))).toEqual(
      cannotStart("broken-acp"),
    );
    expect(await answerOf(probe, agentOf("other", "no-such-agent"))).toEqual(
      cannotStart("no-such-agent"),
    );
  });

  test("old-pi-acp reports the version refusal of pi-acp", async () => {
    const probe = createFixtureProbe();
    expect(await answerOf(probe, agentOf("old", "old-pi-acp"))).toEqual({
      code: "protocol-error" as const,
      message:
        "pi 1.0.3 is not supported; pi-acp needs pi >= 1.0.4 (Install it with `npm install -g @earendil-works/pi-coding-agent`)",
    });
  });

  test("flaky-acp fails the first check of each agent, then answers like pi-acp", async () => {
    const probe = createFixtureProbe();
    const one = agentOf("one", "flaky-acp");
    expect(await answerOf(probe, one)).toEqual(cannotStart("flaky-acp"));
    expect(await answerOf(probe, one)).toEqual(PI_MODELS);
    expect(await answerOf(probe, one)).toEqual(PI_MODELS);
    expect(await answerOf(probe, agentOf("two", "flaky-acp"))).toEqual(cannotStart("flaky-acp"));
  });

  test("decay-acp answers the first check of each agent like pi-acp, then fails", async () => {
    const probe = createFixtureProbe();
    const one = agentOf("one", "decay-acp");
    expect(await answerOf(probe, one)).toEqual(PI_MODELS);
    expect(await answerOf(probe, one)).toEqual(cannotStart("decay-acp"));
    expect(await answerOf(probe, one)).toEqual(cannotStart("decay-acp"));
    expect(await answerOf(probe, agentOf("two", "decay-acp"))).toEqual(PI_MODELS);
  });

  test("extra models follow model-b for their agent id only", async () => {
    const probe = createFixtureProbe();
    probe.addModels(idOf("agent", "big"), 2);
    expect(await answerOf(probe, agentOf("big", "pi-acp"))).toEqual([
      ...PI_MODELS,
      { id: "extra-1", thinkingLevels: ["low", "medium"] },
      { id: "extra-2", thinkingLevels: ["low", "medium"] },
    ]);
    expect(await answerOf(probe, agentOf("small", "pi-acp"))).toEqual(PI_MODELS);
  });

  test("reset forgets the counters and the extra models", async () => {
    const probe = createFixtureProbe();
    const agent = agentOf("one", "flaky-acp");
    probe.addModels(agent.id, 1);
    await probe.probe.check(agent);
    probe.reset();
    expect(await answerOf(probe, agent)).toEqual(cannotStart("flaky-acp"));
    expect(await answerOf(probe, agent)).toEqual(PI_MODELS);
  });
});

describe("fixture catalog", () => {
  const provider = {
    kind: "custom",
    id: "gateway",
    name: "gateway",
    wire: "openai-completions",
    baseUrl: "https://gw.example.com/v1",
    headers: {},
    auth: "api-key",
    keyHeader: "authorization",
    models: [],
  } as const;

  test("offers the models it was given until reset", async () => {
    const catalog = createFixtureCatalog();
    const models = [{ id: "m-2", name: "Model 2", contextWindow: 64000 }];
    catalog.set(models);
    expect(await catalog.catalog.list(provider, "k")).toEqual({ ok: true, value: models });
    catalog.reset();
    expect(await catalog.catalog.list(provider, "k")).toEqual({ ok: true, value: [] });
  });
});
