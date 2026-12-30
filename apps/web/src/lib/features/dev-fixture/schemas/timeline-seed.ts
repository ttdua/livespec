import {
  array,
  exactOptional,
  literal,
  maxLength,
  minLength,
  object,
  picklist,
  pipe,
  string,
  variant,
} from "valibot";

const id = pipe(string(), minLength(1), maxLength(64));
const line = pipe(string(), minLength(1), maxLength(500));
const content = pipe(string(), maxLength(100_000));

export const TIMELINE_SCENARIOS = [
  "running",
  "loop",
  "units",
  "paused",
  "idle",
  "progress",
  "activity",
  "shaping",
  "shaping-spec-source",
  "shaping-rounds",
  "shaping-approved",
  "shaping-failed",
  "large",
] as const;

export type TimelineScenario = (typeof TIMELINE_SCENARIOS)[number];

export const seedTimelineSchema = object({ scenario: picklist(TIMELINE_SCENARIOS) });

const diff = object({ path: line, oldText: exactOptional(content), newText: content });

const sessionStep = variant("kind", [
  object({ kind: literal("start-turn") }),
  object({ kind: literal("finish-turn") }),
  object({ kind: literal("acknowledge"), line }),
  object({ kind: literal("message"), text: pipe(string(), minLength(1), maxLength(10_000)) }),
  object({
    kind: literal("tool-call"),
    name: line,
    status: picklist(["started", "completed", "failed"]),
    diffs: exactOptional(pipe(array(diff), maxLength(30))),
    output: exactOptional(content),
  }),
]);

export const driveSessionSchema = object({
  sessionId: id,
  updates: pipe(array(sessionStep), minLength(1), maxLength(200)),
});

export const driveChangeSchema = object({
  changeId: id,
  to: picklist(["next-phase", "merge"]),
});

export const driveShapingSchema = object({ shapingId: id, progress: line });
