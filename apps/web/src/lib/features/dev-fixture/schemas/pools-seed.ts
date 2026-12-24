import {
  array,
  boolean,
  exactOptional,
  integer,
  maxLength,
  maxValue,
  minLength,
  minValue,
  number,
  object,
  picklist,
  pipe,
  string,
  type InferInput,
  type InferOutput,
} from "valibot";
import { MODEL_TIERS } from "@livespec/contracts";

const text = pipe(string(), minLength(1), maxLength(200));
const count = (max: number) => pipe(number(), integer(), minValue(0), maxValue(max));
const score = pipe(number(), minValue(0), maxValue(1));
const list = <const T extends Parameters<typeof array>[0]>(item: T) =>
  pipe(array(item), maxLength(50));

const provider = object({
  id: text,
  /** Present → a custom provider at this URL; absent → the built-in one. */
  baseUrl: exactOptional(text),
  /** Pool models; a custom provider declares them. */
  models: exactOptional(list(text)),
  key: exactOptional(boolean()),
});

const runtime = object({
  id: text,
  command: text,
  /** Start checks to run; 1 when absent. */
  checks: exactOptional(count(3)),
  off: exactOptional(boolean()),
  extraModels: exactOptional(count(50)),
});

const model = object({
  agentId: text,
  modelId: text,
  enabled: exactOptional(boolean()),
  /** A decider scoring; every score but `backend` is 0.5. */
  scoring: exactOptional(object({ tier: picklist(MODEL_TIERS), backend: exactOptional(score) })),
});

const catalogModel = object({
  id: text,
  name: text,
  contextWindow: exactOptional(count(10_000_000)),
});

const decider = object({
  id: text,
  url: text,
  model: text,
  keyEnv: text,
  timeoutMs: count(600_000),
});

export const seedPoolsSchema = object({
  /** Ids the model registry learns; no model is added to a pool. */
  knownModels: exactOptional(list(text)),
  providers: exactOptional(list(provider)),
  runtimes: exactOptional(list(runtime)),
  models: exactOptional(list(model)),
  catalog: exactOptional(list(catalogModel)),
  deciders: exactOptional(list(decider)),
  strategy: exactOptional(picklist(["ordered", "round-robin", "random"])),
});

export const scorePoolModelSchema = object({
  agentId: text,
  modelId: text,
  tier: picklist(MODEL_TIERS),
  backend: exactOptional(score),
});

export type PoolsSeed = InferInput<typeof seedPoolsSchema>;
export type PoolsSeedValues = InferOutput<typeof seedPoolsSchema>;
export type PoolModelScore = InferOutput<typeof scorePoolModelSchema>;
