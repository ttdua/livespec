import { literal, minLength, object, optional, picklist, pipe, string, variant } from "valibot";
import type { InferOutput } from "valibot";

export const REQUEST_SCENARIOS = [
  "question",
  "not-blocking",
  "needs-notes",
  "gate",
  "gate-awaiting",
  "gate-round-2",
  "answered",
  "withdrawn",
  "small",
  "large",
  "plan-gate",
  "plan-gate-gap",
  "plan-gate-large",
  "plan-gate-limits",
  "ship-gate",
  "question-session",
  "define-gate",
  "define-gate-large",
  "define-gate-round-2",
  "shaping-review",
  "shaping-review-taken",
  "shaping-review-no-change",
] as const;

export type RequestScenario = (typeof REQUEST_SCENARIOS)[number];

export const seedRequestSchema = object({ scenario: picklist(REQUEST_SCENARIOS) });

const text = pipe(string(), minLength(1));

const requestStepSchema = variant("kind", [
  object({ kind: literal("reply"), text }),
  object({ kind: literal("revise"), ask: optional(text) }),
  object({ kind: literal("remove-option"), optionId: text }),
  object({ kind: literal("edit-requirement") }),
  object({ kind: literal("answer"), optionId: text }),
  object({ kind: literal("withdraw"), reason: text }),
  object({ kind: literal("edit-draft"), edit: picklist(["text", "rename", "remove-scenario"]) }),
  object({ kind: literal("take-name"), name: text }),
  object({ kind: literal("empty-draft") }),
  object({ kind: literal("retarget-reference") }),
  object({ kind: literal("merge") }),
  object({
    kind: literal("write-plan"),
    edit: picklist(["gap", "remove-unit", "amend", "markup"]),
  }),
  object({ kind: literal("base-run"), unit: text, state: picklist(["running", "red"]) }),
]);

export type RequestStep = Readonly<InferOutput<typeof requestStepSchema>>;

export const driveRequestSchema = object({
  projectId: text,
  requestId: text,
  step: requestStepSchema,
});

export const requestRoundsSchema = object({ requestId: text });
