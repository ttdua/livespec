/** Failures of the orchestrator's own operations; passthrough codes of other modules are added by the service. */
export type OrchestratorErrorCode =
  | "invalid-message"
  | "message-not-found"
  | "invalid-cursor"
  | "invalid-page"
  | "not-attached"
  | "change-not-found"
  | "change-closed"
  | "not-started"
  | "shaping-not-found"
  | "invalid-routing"
  | "already-routed"
  | "question-not-found"
  | "question-closed";
