import type { EffortTriggerKind } from "@livespec/contracts";

export {
  EFFORT_TRIGGER_KINDS,
  MILESTONE_KINDS,
  isMilestoneKind,
  type EffortTriggerKind,
} from "@livespec/contracts";

export type EffortTrigger = {
  readonly kind: EffortTriggerKind;
  readonly id: string;
  readonly text: string;
};
