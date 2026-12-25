import { describe, expect, test } from "bun:test";
import type { DeciderStrategy } from "@livespec/decider-system-one";
import { SKILL_DELIVERIES } from "@livespec/model-pools";
import * as v from "valibot";
import {
  deciderEntrySchema,
  deciderMoveSchema,
  deciderSwitchSchema,
  strategySchema,
} from "../../../apps/web/src/lib/features/settings/schemas/decider.schema.ts";
import { projectModelsSchema } from "../../../apps/web/src/lib/features/settings/schemas/project-models.schema.ts";
import { reviewerIndependenceSchema } from "../../../apps/web/src/lib/features/settings/schemas/reviewer-independence.schema.ts";
import {
  modelFormSchema,
  runtimeAddSchema,
  runtimeEditSchema,
  runtimeSwitchSchema,
} from "../../../apps/web/src/lib/features/settings/schemas/worker-pool.schema.ts";

const WHOLE = "Use a whole number of at least 1.";

const issuesOf = (schema: v.GenericSchema, input: unknown) => {
  const result = v.safeParse(schema, input);
  return (result.issues ?? []).map((i) => ({ path: v.getDotPath(i), message: i.message }));
};

const edit = { agentId: "pi", command: "pi-acp", skillDelivery: "flag", sessionLimit: 2 };
const custom = { runtime: "custom", id: "goose", command: "goose", skillDelivery: "inline" };

describe("runtime schemas", () => {
  test.each([0, 1.5, undefined])("a limit of %p is refused", (sessionLimit) => {
    const refused = [{ path: "sessionLimit", message: WHOLE }];
    expect(issuesOf(runtimeEditSchema, { ...edit, sessionLimit })).toEqual(refused);
    expect(issuesOf(runtimeAddSchema, { ...custom, sessionLimit })).toEqual(refused);
  });

  test("an edit needs a command", () => {
    const refused = [{ path: "command", message: "Enter a command." }];
    expect(issuesOf(runtimeEditSchema, { ...edit, command: "  " })).toEqual(refused);
    expect(issuesOf(runtimeEditSchema, { ...edit, command: undefined })).toEqual(refused);
  });

  test.each([undefined, ""])("a custom runtime with the command %p is refused", (command) => {
    expect(issuesOf(runtimeAddSchema, { ...custom, command, sessionLimit: 2 })).toEqual([
      { path: "command", message: "Enter a command." },
    ]);
  });

  test("a custom runtime needs an id and a delivery method", () => {
    const input = { runtime: "custom", command: "goose", sessionLimit: 2 };
    expect(issuesOf(runtimeAddSchema, input).map((i) => i.path)).toEqual(["id", "skillDelivery"]);
  });

  test("a known runtime needs no custom field", () => {
    expect(v.parse(runtimeAddSchema, { runtime: "pi" })).toEqual({ runtime: "pi", args: [] });
  });

  test("the reserved id is left to the domain", () => {
    expect(issuesOf(runtimeAddSchema, { ...custom, id: "pi-ai", sessionLimit: 1 })).toEqual([]);
  });

  test("an argument line stays one argument", () => {
    expect(v.parse(runtimeEditSchema, { ...edit, args: "a b\n\n --x \n" }).args).toEqual([
      "a b",
      "--x",
    ]);
  });

  test.each(SKILL_DELIVERIES)("the delivery method %s of the pool is accepted", (skillDelivery) => {
    expect(issuesOf(runtimeEditSchema, { ...edit, skillDelivery })).toEqual([]);
    expect(issuesOf(runtimeAddSchema, { ...custom, skillDelivery, sessionLimit: 1 })).toEqual([]);
  });

  test("the switch posts a boolean as text", () => {
    expect(v.parse(runtimeSwitchSchema, { agentId: "pi", enabled: "false" }).enabled).toBe(false);
  });
});

const shown = {
  enabled: false,
  tier: null,
  sessionLimit: null,
  breaksCache: null,
  scores: { backend: 0.4 },
};
const model = {
  agentId: "pi",
  modelId: "openai/gpt-6",
  shown: JSON.stringify(shown),
  tier: "",
  breaksCache: "",
  scores: [{ tag: "backend", value: 0.4 }, { tag: "code-review" }],
};

describe("model form schema", () => {
  test("an empty limit and an absent score are accepted", () => {
    const parsed = v.parse(modelFormSchema, model);
    expect(parsed.shown).toEqual(shown);
    expect(parsed.enabled).toBe(false);
    expect(parsed.sessionLimit).toBeUndefined();
    expect(parsed.scores).toEqual([{ tag: "backend", value: 0.4 }, { tag: "code-review" }]);
  });

  test("a score above 1 is refused on its field", () => {
    const scores = [{ tag: "backend", value: 1.2 }];
    expect(issuesOf(modelFormSchema, { ...model, scores })).toEqual([
      { path: "scores.0.value", message: "Use a number from 0 to 1." },
    ]);
  });

  test("a limit of 0 is refused", () => {
    expect(issuesOf(modelFormSchema, { ...model, sessionLimit: 0 })).toEqual([
      { path: "sessionLimit", message: WHOLE },
    ]);
  });

  test.each(["{", "{}", JSON.stringify({ ...shown, tier: "huge" })])(
    "a malformed shown is refused: %s",
    (text) => {
      expect(v.safeParse(modelFormSchema, { ...model, shown: text }).success).toBe(false);
    },
  );
});

const entry = {
  id: "jev",
  url: "https://api.typesafe.ai/v1/systemone",
  model: "jev-latest",
  keyEnv: "TYPESAFE_API_KEY",
  timeoutMs: 1500,
};

/** Does not type-check once the decider list has a strategy the form cannot post. */
const postable = (strategy: DeciderStrategy): v.InferOutput<typeof strategySchema>["strategy"] =>
  strategy;

describe("decider and settings schemas", () => {
  test.each([0, 1.5, undefined])("a timeout of %p is refused", (timeoutMs) => {
    expect(issuesOf(deciderEntrySchema, { ...entry, timeoutMs })).toEqual([
      { path: "timeoutMs", message: WHOLE },
    ]);
  });

  test("an entry, a move, a switch and a strategy parse", () => {
    expect(v.parse(deciderEntrySchema, entry)).toEqual(entry);
    expect(v.parse(deciderMoveSchema, { id: "b", direction: "up" }).direction).toBe("up");
    expect(v.parse(deciderSwitchSchema, { id: "b", enabled: "true" }).enabled).toBe(true);
    const strategy = postable("round-robin");
    expect(v.parse(strategySchema, { strategy }).strategy).toBe(strategy);
  });

  test("an unchecked box of the project models and reviewer forms is false", () => {
    const project = { projectId: "p", expectedVersion: 1, mode: "premium" };
    expect(v.parse(projectModelsSchema, project).frontier).toBe(false);
    expect(v.parse(reviewerIndependenceSchema, { expectedVersion: 1 })).toEqual({
      expectedVersion: 1,
      reviewerIndependence: false,
    });
  });
});
