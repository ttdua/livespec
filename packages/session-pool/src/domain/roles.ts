import type { SessionRole } from "@livespec/contracts";

/**
 * Roles that must not change project files: the agent's built-in write tools are withheld and the
 * agent process runs in the OS sandbox.
 */
export const READ_ONLY_ROLES: readonly SessionRole[] = ["shaping", "scout", "reviewer", "verifier"];

/** Built-in agent tools that change files; withheld from read-only roles. */
export const WRITE_TOOLS: readonly string[] = ["edit", "write"];
