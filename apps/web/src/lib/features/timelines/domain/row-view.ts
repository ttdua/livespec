import type { TimelineRow, UnitLine, UnitStep } from "./types.ts";

export type Outcome = NonNullable<TimelineRow["outcome"]> | UnitStep["outcome"];

const MARKS: Readonly<Record<Outcome, string>> = {
  current: "●",
  running: "●",
  done: "✓",
  green: "✓",
  clean: "✓",
  returned: "←",
  red: "✗",
  findings: "!",
  stopped: "■",
};

const NO_OUTCOME_MARK = "·";

/** The sign before a row; decoration only, as the row also shows its outcome in words. */
export const rowMark = (outcome: Outcome | undefined): string =>
  outcome === undefined ? NO_OUTCOME_MARK : MARKS[outcome];

const REQUEST_STATES = { current: "open", done: "answered" } as const;

/** The outcome of a row in words; `undefined` when it has none or its note already tells it. */
export function outcomeLabel({ kind, outcome }: TimelineRow): string | undefined {
  if (outcome === undefined || kind === "phase") return outcome;
  if (kind === "review") return outcome === "current" ? "running" : undefined;
  if (kind !== "request") return undefined;
  return outcome === "current" || outcome === "done" ? REQUEST_STATES[outcome] : undefined;
}

/** The texts of the row are a request's or were written by the user, so they can hold chips. */
export const mayHoldChips = ({ kind, actor }: TimelineRow): boolean =>
  kind === "request" || (kind === "shaping" && actor === "you");

/** `review · security`: a unit step with its reviewer persona. */
export const unitStepTitle = ({ name, persona }: UnitStep): string =>
  persona === undefined ? name : `${name} · ${persona}`;

/** Names a unit's line under one timeline row; a unit can have a line under several. */
export const unitLineKey = (rowKey: string, unitId: string): string => `${rowKey}/${unitId}`;

export type UnitLineView = Readonly<{
  /** The step names in order: `implement → review`. */
  steps: string;
  /** The latest outcome, then the unit's status and what it waits for. */
  state: string;
  /** The latest outcome; absent for a unit without steps. */
  outcome?: UnitStep["outcome"];
}>;

export function unitLineView({ steps, status, waitsFor }: UnitLine): UnitLineView {
  const outcome = steps.at(-1)?.outcome;
  const parts = new Set<string | undefined>([outcome, status]);
  if (waitsFor.length > 0) parts.add(`waits for ${waitsFor.join(", ")}`);
  return {
    steps: steps.map((step) => step.name).join(" → "),
    state: [...parts].filter((part) => part !== undefined).join(" · "),
    ...(outcome === undefined ? {} : { outcome }),
  };
}
