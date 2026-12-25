import type { ServiceErrorCode } from "@livespec/orchestrator";

/** HTTP status of a refused redirect or pick: a missing target is 404, any other refusal 409. */
export function redirectStatus(code: ServiceErrorCode): 404 | 409 {
  return code.endsWith("-not-found") ? 404 : 409;
}
