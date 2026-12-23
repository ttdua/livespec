import type { ShippingDeps } from "./deps.ts";

/**
 * One synchronisation per call: approvals, unfinished stages, then the pull requests that are
 * due. The due times are kept in memory between calls. A throw for one change is logged and does
 * not stop the others.
 */
export function createSync(_deps: ShippingDeps): () => Promise<void> {
  return async () => {
    throw new Error("not implemented");
  };
}
