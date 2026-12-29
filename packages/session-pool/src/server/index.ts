export { openableCaches } from "../sandbox/caches.ts";
export { isWithin, overlapsLockedPath } from "../sandbox/confinement.ts";
export { createSessionPool } from "./pool.ts";
export { createMcpOrigin } from "./origin.ts";
export { systemTimers } from "./timers.ts";
export { sqliteSessionRepository } from "../store/index.ts";
export { poolMainSessions, type MainSessionsPort } from "./main-sessions.ts";
export { createRoleHolders, type RoleHolders } from "./role-holders.ts";
export {
  createShapingSessions,
  type ShapingSessions,
  type ShapingSessionSource,
} from "./shaping-sessions.ts";
export type { SessionRepository } from "../store/index.ts";
export type { SessionPin } from "../store/records.ts";
export type {
  ChangeProgress,
  CoreSkillPaths,
  EnqueueOptions,
  LaunchBlockReason,
  McpOrigin,
  OpenSessionRequest,
  PoolTimers,
  Replaced,
  SessionPool,
  SessionPoolDeps,
  SessionPoolErrorCode,
  SessionView,
} from "./deps.ts";
export type { ActivityRow } from "../domain/values.ts";
export type { ToolDetail, ToolSummary } from "../domain/tool-detail.ts";
export type { TurnRecord } from "../domain/turn-record.ts";
export type { TriggerRef } from "../domain/trigger-ref.ts";
export {
  createSessionScratch,
  type OpenedFolders,
  type ScratchOwner,
  type ScratchPlace,
  type SessionScratch,
  type SessionScratchDeps,
} from "../scratch/session-scratch.ts";
