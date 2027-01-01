import { domainError, err, ok, type Result } from "@livespec/contracts";
import type { RequestError } from "./request.ts";

/**
 * `owned-by-shaping` for the kind `shaping-review`, which only its Shaping opens, revises or
 * withdraws. Takes a kind that was not validated yet.
 */
export function requireNotShapingOwned(kind: unknown): Result<undefined, RequestError> {
  return kind === "shaping-review"
    ? err(domainError("owned-by-shaping", "only its Shaping changes a Shaping review"))
    : ok(undefined);
}
