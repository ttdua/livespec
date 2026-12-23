import type { SessionId } from "@livespec/contracts";
import type { Attempt } from "./attempt.ts";
import type { LoopPin, LoopSession } from "./facts.ts";

const ROUND_FOUR = 4;
const HIGHEST_EFFORT_ROUND = 5;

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
  const highestEffort = i.round >= HIGHEST_EFFORT_ROUND;
  const fresh = { kind: "open", highestEffort, ...closing(i.latest) } as const;
  if (i.round >= ROUND_FOUR && (newest === undefined || newest.round < ROUND_FOUR)) {
    return { ...fresh, roundFour: true, ...(highestEffort ? { pin: { effort: "max" } } : {}) };
  }
  if (newest === undefined) return { ...fresh, roundFour: false };
  if (i.usable) return { kind: "reuse", attempt: newest, highestEffort };
  const pin = pinOf(i.latest, highestEffort);
  const launched = i.latest?.model !== undefined;
  return { ...fresh, roundFour: i.round >= ROUND_FOUR && !launched, ...(pin ? { pin } : {}) };
}

const closing = (latest: LoopSession | undefined): { readonly close?: SessionId } =>
  latest === undefined || latest.state === "closed" || latest.state === "failed"
    ? {}
    : { close: latest.id };

function pinOf(latest: LoopSession | undefined, highestEffort: boolean): LoopPin | undefined {
  const model = latest?.model;
  const effort = highestEffort ? "max" : latest?.effort;
  if (effort === undefined || (model === undefined && !highestEffort)) return undefined;
  return model === undefined ? { effort } : { model, effort };
}
