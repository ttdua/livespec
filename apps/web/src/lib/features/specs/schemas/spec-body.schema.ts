import * as v from "valibot";

const badgeSchema = v.object({ changeId: v.string(), name: v.string() });

const historySchema = v.object({
  itemId: v.string(),
  itemTitle: v.string(),
  version: v.number(),
  changeName: v.string(),
  removed: v.boolean(),
  createdAt: v.string(),
});

const extras = { badges: v.array(badgeSchema), history: v.array(historySchema) };

// `then` as an object literal key trips `unicorn/no-thenable`, so its entry comes from a list.
const scenarioSchema = v.object({
  name: v.string(),
  when: v.array(v.string()),
  ...v.entriesFromList(["then"], v.array(v.string())),
});

/** One schema per dialog kind: the dialog stack hands a panel its `body` untyped. */
export const capabilityBodySchema = v.object({
  kind: v.literal("capability"),
  purpose: v.string(),
  paths: v.array(v.string()),
  ...extras,
});
export const requirementBodySchema = v.object({
  kind: v.literal("requirement"),
  text: v.string(),
  scenarios: v.array(scenarioSchema),
  ...extras,
});
export const productBodySchema = v.object({
  kind: v.literal("product"),
  text: v.string(),
  ...extras,
});
export const constraintsBodySchema = v.object({
  kind: v.literal("constraints"),
  text: v.string(),
  ...extras,
});
export const termBodySchema = v.object({
  kind: v.literal("glossary-term"),
  definition: v.string(),
  ...extras,
});
export const decisionBodySchema = v.object({
  kind: v.literal("decision"),
  number: v.number(),
  title: v.string(),
  body: v.string(),
  status: v.picklist(["accepted", "superseded"]),
  ...extras,
});
