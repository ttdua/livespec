import type { EffortTriggerKind } from "../../src/domain/triggers.ts";
import {
  idOf,
  type Effort,
  type ModelTier,
  type ProjectMode,
  type SessionRole,
} from "@livespec/contracts";
import { EFFORT_SEED } from "../../src/domain/effort-params.ts";
import { RUBRIC_VERSION } from "../../src/domain/rubric.ts";
import type { DecisionRecord } from "../../src/domain/records.ts";
import { TIER_SEED } from "../../src/domain/tier-params.ts";
import { defined } from "./defined.ts";

let counter = 0;
const PROJECT = idOf("project", "p");
const MODE_INDEX = { budget: 0, standard: 1, premium: 2 } as const;

/** A fresh instant: each record is one second after the previous. */
const nextInstant = (): Date => new Date(Date.UTC(2026, 0, 1) + (counter += 1) * 1000);

export type SessionOptions = {
  readonly mode?: ProjectMode;
  readonly role?: SessionRole;
  readonly sessionId?: string;
  readonly entry?: string;
  readonly answeredBy?: string;
  readonly tierScore?: number;
  readonly effortScore?: number;
  readonly offered?: readonly ModelTier[];
  readonly at?: Date;
  /** The decision ended with `no-candidate`: it holds no answer. */
  readonly refused?: true;
  /** Rubric version the decision was asked under; `null` omits it (version 0). */
  readonly rubricVersion?: number | null;
};

export function sessionRecord(o: SessionOptions = {}): DecisionRecord {
  const mode = o.mode ?? "standard";
  const id = `s-${(counter += 1)}`;
  const effortParams = defined(EFFORT_SEED[MODE_INDEX[mode]]);
  return {
    id,
    projectId: PROJECT,
    sessionId: idOf("session", o.sessionId ?? id),
    kind: "session",
    mode,
    role: o.role ?? "implementer",
    requestId: id,
    occurredAt: o.at ?? nextInstant(),
    entry: o.entry ?? "A",
    failedEntries: [],
    answer: o.refused === true ? null : "chosen",
    reason: "r",
    ...(o.answeredBy === undefined ? {} : { answeredBy: o.answeredBy }),
    ...(o.rubricVersion === null ? {} : { rubricVersion: o.rubricVersion ?? RUBRIC_VERSION }),
    tier: {
      offeredTiers: o.offered ?? ["basic", "broad", "deep"],
      ...(o.tierScore === undefined ? {} : { tierScore: o.tierScore }),
      cutPoints: defined(TIER_SEED[MODE_INDEX[mode]]),
      requested: "broad",
      used: "broad",
      rule: "cut",
    },
    effort: {
      ...(o.effortScore === undefined ? {} : { score: o.effortScore }),
      params: effortParams,
      level: "medium",
      noop: false,
    },
  };
}

export type MilestoneOptions = {
  readonly mode?: ProjectMode;
  readonly sessionId: string;
  readonly kind?: EffortTriggerKind;
  readonly triggers?: readonly { kind: EffortTriggerKind; id: string }[];
  readonly entry?: string;
  readonly score?: number;
  readonly level?: Effort;
  readonly noop?: boolean;
  readonly at?: Date;
  readonly answer?: string | null;
  readonly rubricVersion?: number | null;
};

export function milestoneRecord(o: MilestoneOptions): DecisionRecord {
  const mode = o.mode ?? "standard";
  const id = `m-${(counter += 1)}`;
  return {
    id,
    projectId: PROJECT,
    sessionId: idOf("session", o.sessionId),
    kind: "effort",
    mode,
    ...(o.triggers === undefined
      ? { triggers: [{ kind: o.kind ?? "gate", id }] }
      : o.triggers.length === 0
        ? {}
        : { triggers: o.triggers }),
    requestId: id,
    occurredAt: o.at ?? nextInstant(),
    entry: o.entry ?? "A",
    failedEntries: [],
    answer: o.answer === undefined ? null : o.answer,
    reason: "r",
    ...(o.rubricVersion === null ? {} : { rubricVersion: o.rubricVersion ?? RUBRIC_VERSION }),
    effort: {
      ...(o.score === undefined ? {} : { score: o.score }),
      params: defined(EFFORT_SEED[MODE_INDEX[mode]]),
      level: o.level ?? "medium",
      noop: o.noop ?? false,
    },
  };
}
