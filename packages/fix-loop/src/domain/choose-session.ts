import type { SessionId } from "@livespec/contracts";
import { fixLoopStep, type FixLoopStep } from "@livespec/decider";
import type { Attempt } from "./attempt.ts";
import type { LoopPin, LoopSession } from "./facts.ts";

/** The first round up to `round` whose step is of `kind`; `undefined` when `round` is before it. */
export function firstRoundOf(kind: FixLoopStep["kind"], round: number): number | undefined {
  return Array.from({ length: round }, (_, at) => at + 1).find((r) => fixLoopStep(r).kind === kind);
}

/** Whether `round` is that of the fresh implementer on a higher tier, or a later one. */
export const isEscalated = (round: number): boolean =>
  firstRoundOf("fresh-implementer", round) !== undefined;

export type SessionChoice =
  | { readonly kind: "reuse"; readonly attempt: Attempt; readonly highestEffort: boolean }
  | {
      readonly kind: "open";
      readonly pin?: LoopPin;
      readonly highestEffort: boolean;
      /** The session is the fresh one of round 4 and is launched as round 4. */
      readonly roundFour: boolean;
      /** The session the new one follows, to be closed. */
      readonly close?: SessionId;
    };

export type SessionQuestion = {
  readonly round: number;
  readonly budgetFrom: number;
  /** The unit's attempts in the repository's order; the latest of the current budget counts. */
  readonly attempts: readonly Attempt[];
  /** The latest session of the newest attempt's task. */
  readonly latest?: LoopSession;
  /** Whether `latest` can take the round. */
  readonly usable: boolean;
};

/** The session a round runs in. */
export function chooseSession(i: SessionQuestion): SessionChoice {
  const newest = i.attempts
    .filter((a) => a.budgetFrom === i.budgetFrom)
    .toSorted((a, b) => a.round - b.round || a.openedAt.getTime() - b.openedAt.getTime())
    .at(-1);
  const step = fixLoopStep(i.round);
  const highestEffort = step.kind === "resume-round-four";
  const escalated = isEscalated(i.round);
  const fresh = { kind: "open", highestEffort, ...closing(i.latest) } as const;
  const escalatedBefore = newest !== undefined && isEscalated(newest.round);
  const highest = step.kind === "resume-round-four" ? step.effort : undefined;
  if (escalated && !escalatedBefore) {
    return { ...fresh, roundFour: true, ...(highest ? { pin: { effort: highest } } : {}) };
  }
  if (newest === undefined) return { ...fresh, roundFour: false };
  if (i.usable) return { kind: "reuse", attempt: newest, highestEffort };
  const pin = pinOf(i.latest, highest);
  const launched = i.latest?.model !== undefined;
  return { ...fresh, roundFour: escalated && !launched, ...(pin ? { pin } : {}) };
}

const closing = (latest: LoopSession | undefined): { readonly close?: SessionId } =>
  latest === undefined || latest.state === "closed" || latest.state === "failed"
    ? {}
    : { close: latest.id };

/** `highest` is the effort the round asks for, when it asks for one. */
function pinOf(
  latest: LoopSession | undefined,
  highest: LoopPin["effort"] | undefined,
): LoopPin | undefined {
  const model = latest?.model;
  const effort = highest ?? latest?.effort;
  if (effort === undefined || (model === undefined && highest === undefined)) return undefined;
  return model === undefined ? { effort } : { model, effort };
}
