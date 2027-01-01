export * from "./domain/change.ts";
export { validateNewChange, type NewChange, type InvalidChange } from "./domain/validate-change.ts";
export { allocateName } from "./domain/names.ts";
export { findCycle } from "./domain/dependencies.ts";
export { slotOrder } from "./domain/slot-order.ts";
export type { Decision, Facts, NewStep, Outcome } from "./domain/decision.ts";
export * from "./domain/lifecycle.ts";
export { exitIssues, type ExitFacts } from "./domain/exit-issues.ts";
export { decideNextPhase, decideMerge, type MoveDecision } from "./domain/phase-moves.ts";
export {
  decideReturn,
  type LatestStuck,
  type ReturnDecision,
  type ReturnInput,
} from "./domain/return.ts";
export { deriveStatus, type StatusContext } from "./domain/status.ts";
export { decideScope, scopeState } from "./domain/scope.ts";
export { changesMigrations, sqliteChangeRepositories, type ChangesTables } from "./store/index.ts";
export type * from "./server/ports.ts";
export { decideAuthoring } from "./domain/authoring.ts";
export {
  defineGateContentRefusal,
  defineGateRefusal,
  type DefineGateFacts,
} from "./domain/define-gate.ts";
export { decideCreate, type CreateContext } from "./domain/create.ts";
export {
  createChangesService,
  type ChangeRow,
  type ChangesService,
  type PhaseGate,
  type ProgressReport,
  type ReturnOutcome,
  type ReturnRequest,
} from "./server/changes-service.ts";
export { CHANGE_MESSAGE_EFFECT, changeEffectHandlers } from "./server/messages.ts";
export { phaseEntryKey } from "./server/phase-entry.ts";
export { changeItemSource } from "./server/item-source.ts";
export type { ChangesServiceDeps } from "./server/deps.ts";
export {
  createChangeHolderSource,
  type ChangeHolder,
  type ChangeHolderSource,
} from "./server/holder-source.ts";
export {
  InsertConflict,
  appendContextInUnit,
  checkAuthoringInUnit,
  createInUnit,
  stagesInUnit,
} from "./server/in-unit.ts";
