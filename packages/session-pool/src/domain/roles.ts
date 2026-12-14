import type { SessionRole } from "@livespec/contracts";

/** Roles that must not change files through the agent's built-in tools. */
export const READ_ONLY_ROLES: readonly SessionRole[] = ["shaping", "scout", "reviewer", "verifier"];
