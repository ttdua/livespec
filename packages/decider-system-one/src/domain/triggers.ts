/** Every kind of effort trigger; the first three are milestones. */
export const EFFORT_TRIGGER_KINDS = [
  "phase",
  "gate",
  "answer",
  "chat",
  "instruction",
  "ci-failed",
  "review-comment",
] as const;

export type EffortTriggerKind = (typeof EFFORT_TRIGGER_KINDS)[number];

export const MILESTONE_KINDS = ["phase", "gate", "answer"] as const;

export type EffortTrigger = {
  readonly kind: EffortTriggerKind;
  readonly id: string;
  readonly text: string;
};

export const isMilestoneKind = (k: EffortTriggerKind): boolean =>
  MILESTONE_KINDS.some((m) => m === k);
