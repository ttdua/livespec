import type { DevAdapters } from "./dev-extensions.ts";

/** Production shape: no development adapters. */
export const devAdapters: DevAdapters = { adapters: () => ({}) };
