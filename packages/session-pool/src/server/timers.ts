import type { PoolTimers } from "./deps.ts";

export const systemTimers: PoolTimers = {
  after(ms, f) {
    const handle = setTimeout(f, ms);
    return { cancel: () => clearTimeout(handle) };
  },
};
