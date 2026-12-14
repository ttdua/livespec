import type { ForgeErrorCode, GitErrorCode } from "@livespec/contracts";

/** Failure codes a seed may name; one list for the schemas and the fixtures. */
export const FORGE_ERROR_CODES = [
  "not-found",
  "unauthorized",
  "conflict",
  "invalid",
  "rate-limited",
  "unavailable",
] as const satisfies readonly ForgeErrorCode[];

export const GIT_ERROR_CODES = [
  "not-found",
  "exists",
  "dirty",
  "conflict",
  "not-fast-forward",
  "rejected",
  "nothing-to-commit",
  "unauthorized",
  "failed",
] as const satisfies readonly GitErrorCode[];
