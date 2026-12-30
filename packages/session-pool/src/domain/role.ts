import type { SessionRole } from "@livespec/contracts";

/** Whether a subject has one such role, whose sessions are numbered from 1. */
export const isNumberedRole = (role: SessionRole): role is "main" | "shaping" =>
  role === "main" || role === "shaping";

/** The key naming the role a session opened for `taskId` belongs to, within its subject. */
export const roleKeyOf = (role: SessionRole, taskId: string): string =>
  isNumberedRole(role) ? role : taskId;
