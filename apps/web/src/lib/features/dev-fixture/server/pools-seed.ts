import {
  idOf,
  type AgentId,
  type ModelScoring,
  type Result,
  type Scored,
} from "@livespec/contracts";
import type { DeciderList } from "@livespec/decider-system-one/server";
import type { ModelPools } from "@livespec/model-pools/server";
import type { Resolver } from "@livespec/di";
import { DeciderListToken, ModelPoolsToken } from "#lib/server/composition/tokens.ts";
import type { PoolModelScore, PoolsSeedValues } from "../schemas/pools-seed.ts";
import type { FixtureCatalog } from "./fixture-catalog.ts";
import type { FixtureProbe } from "./fixture-probe.ts";
import type { Handles } from "./handles.ts";
import type { ModelsFixture } from "./models-fixture.ts";

/** The services and fakes the pools seed writes through. */
export interface PoolsSeedPorts {
  pools: Pick<
    ModelPools,
    | "registerProvider"
    | "builtinProviderChoices"
    | "setProviderKey"
    | "addOrchestratorModel"
    | "addAgent"
    | "editAgent"
    | "checkAgent"
    | "editModel"
    | "applyScoring"
  >;
  deciders: Pick<DeciderList, "addEntry" | "setStrategy">;
  probe: Pick<FixtureProbe, "addModels">;
  catalog: Pick<FixtureCatalog, "set">;
  models: Pick<ModelsFixture, "add">;
}

type Provider = NonNullable<PoolsSeedValues["providers"]>[number];
type Runtime = NonNullable<PoolsSeedValues["runtimes"]>[number];
type Model = NonNullable<PoolsSeedValues["models"]>[number];

const FIXTURE_KEY = "fixture-key";

/** An unscored tag of a fixture scoring. */
const PLAIN_SCORE = 0.5;

function plainScores(): Record<Scored, number> {
  return {
    investigation: PLAIN_SCORE,
    specification: PLAIN_SCORE,
    planning: PLAIN_SCORE,
    writing: PLAIN_SCORE,
    verification: PLAIN_SCORE,
    backend: PLAIN_SCORE,
    frontend: PLAIN_SCORE,
    data: PLAIN_SCORE,
    infrastructure: PLAIN_SCORE,
    testing: PLAIN_SCORE,
    debugging: PLAIN_SCORE,
    "code-review": PLAIN_SCORE,
    "security-review": PLAIN_SCORE,
    "ui-design": PLAIN_SCORE,
    "long-context": PLAIN_SCORE,
    "tool-reliability": PLAIN_SCORE,
    "instruction-following": PLAIN_SCORE,
    speed: PLAIN_SCORE,
  };
}

function seeded<T>(what: string, result: Result<T, { message: string }>): T {
  if (!result.ok) throw new Error(`seedPools: ${what}: ${result.error.message}`);
  return result.value;
}

function providerInput(ports: PoolsSeedPorts, { id, baseUrl, models = [] }: Provider): unknown {
  if (baseUrl === undefined) {
    const builtin = ports.pools.builtinProviderChoices().find((p) => p.id === id);
    if (builtin === undefined) throw new Error(`seedPools: no built-in provider ${id}`);
    return { kind: "builtin", ...builtin };
  }
  return {
    kind: "custom",
    id,
    name: id,
    wire: "openai-completions",
    baseUrl,
    headers: {},
    auth: "api-key",
    keyHeader: "authorization",
    models: models.map((model) => ({
      id: model,
      name: model,
      contextWindow: 128000,
      maxTokens: 16384,
      reasoning: false,
    })),
  };
}

async function seedProvider(ports: PoolsSeedPorts, provider: Provider): Promise<void> {
  const { id, models = [], key = false } = provider;
  const input = providerInput(ports, provider);
  if (provider.baseUrl === undefined) {
    for (const model of models) ports.models.add(`${id}/${model}`);
  }
  seeded(`provider ${id}`, await ports.pools.registerProvider(input));
  if (key) seeded(`key of ${id}`, await ports.pools.setProviderKey(id, FIXTURE_KEY));
  for (const model of models) {
    seeded(`pool model ${id}/${model}`, await ports.pools.addOrchestratorModel(`${id}/${model}`));
  }
}

async function seedRuntime(ports: PoolsSeedPorts, runtime: Runtime): Promise<void> {
  const { id, command, checks = 1, off = false, extraModels = 0 } = runtime;
  const { id: agentId } = seeded(
    `runtime ${id}`,
    await ports.pools.addAgent({
      id,
      command,
      args: [],
      skillDelivery: "flag",
      sessionLimit: 1,
    }),
  );
  ports.probe.addModels(agentId, extraModels);
  for (let n = 0; n < checks; n++) {
    seeded(`check of ${id}`, await ports.pools.checkAgent(agentId));
  }
  if (off) seeded(`runtime ${id}`, await ports.pools.editAgent(agentId, { enabled: false }));
}

async function score(
  pools: Pick<ModelPools, "applyScoring">,
  agentId: AgentId,
  { modelId, tier, backend }: Omit<PoolModelScore, "agentId">,
): Promise<void> {
  const scoring: ModelScoring = {
    tier,
    scores: { ...plainScores(), ...(backend === undefined ? {} : { backend }) },
    reason: "scored by the dev fixture",
  };
  seeded(`scoring of ${modelId}`, await pools.applyScoring({ agentId, modelId }, scoring));
}

async function seedModel(ports: PoolsSeedPorts, model: Model): Promise<void> {
  const { modelId, enabled, scoring } = model;
  const agentId = idOf("agent", model.agentId);
  if (enabled !== undefined) {
    seeded(`model ${modelId}`, await ports.pools.editModel({ agentId, modelId }, { enabled }));
  }
  if (scoring !== undefined) await score(ports.pools, agentId, { modelId, ...scoring });
}

/** Stores what `input` describes, registry ids first and models after their runtimes. */
export async function seedPoolsOn(ports: PoolsSeedPorts, input: PoolsSeedValues): Promise<void> {
  for (const id of input.knownModels ?? []) ports.models.add(id);
  if (input.catalog !== undefined) ports.catalog.set(input.catalog);
  for (const provider of input.providers ?? []) await seedProvider(ports, provider);
  for (const runtime of input.runtimes ?? []) await seedRuntime(ports, runtime);
  for (const model of input.models ?? []) await seedModel(ports, model);
  for (const decider of input.deciders ?? []) {
    seeded(`decider ${decider.id}`, await ports.deciders.addEntry(decider));
  }
  if (input.strategy !== undefined) await ports.deciders.setStrategy(input.strategy);
}

/** Scores one worker model as a decider would. */
export async function scorePoolModelOn(
  pools: Pick<ModelPools, "applyScoring">,
  { agentId, ...rest }: PoolModelScore,
): Promise<void> {
  await score(pools, idOf("agent", agentId), rest);
}

/** Binds the pools seed ports to the services of an app scope. */
export function poolsSeedPorts(
  scope: Resolver,
  handles: Pick<Handles, "probe" | "catalog" | "models">,
): PoolsSeedPorts {
  return {
    pools: scope.resolve(ModelPoolsToken),
    deciders: scope.resolve(DeciderListToken),
    probe: handles.probe,
    catalog: handles.catalog,
    models: handles.models,
  };
}
