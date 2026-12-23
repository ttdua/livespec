import type { FetchFn } from "../../src/rest/fetch.ts";

/** A stub that satisfies Bun's `typeof fetch`, which also carries `preconnect`. */
export function fetchStub(fn: FetchFn): typeof fetch {
  return Object.assign(fn, { preconnect: () => {} });
}
