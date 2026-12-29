import type { SessionRole } from "@livespec/contracts";

/** The key naming the role a session opened for `taskId` belongs to, within its subject. */
export const roleKeyOf = (role: SessionRole, taskId: string): string =>
  role === "main" || role === "shaping" ? role : taskId;
