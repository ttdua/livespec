import type { TimelineStep } from "@livespec/changes";
import type { ChangeFacts } from "./types.ts";

export type PhaseStep = TimelineStep & Readonly<{ phaseId: string }>;

/** The step entered a phase, forward or back. */
export const isPhaseStep = (step: TimelineStep): step is PhaseStep =>
  (step.kind === "phase-entered" || step.kind === "phase-returned") && step.phaseId !== undefined;

/** Phase kinds whose document is stored in its latest version only. */
export const hasDocument = (step: PhaseStep): boolean =>
  step.phaseKind === "specify" || step.phaseKind === "plan";

/** No later iteration of the step's phase kind exists: the stored document is its own. */
export const isLatestOfKind = (facts: ChangeFacts, step: PhaseStep): boolean =>
  !facts.steps.some((s) => isPhaseStep(s) && s.phaseKind === step.phaseKind && s.seq > step.seq);
