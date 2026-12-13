import type { SessionRole } from "@livespec/contracts";

/** Only main and Shaping sessions on a model that tolerates an effort change get one. */
export function milestoneEligible(s: {
  readonly role: SessionRole;
  readonly breaksCache: boolean;
}): boolean {
  return (s.role === "main" || s.role === "shaping") && !s.breaksCache;
}
