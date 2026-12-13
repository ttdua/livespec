import type { McpOrigin } from "./deps.ts";

/** A holder for the daemon's origin: the first `set` wins and notifies the listeners once. */
export function createMcpOrigin(): McpOrigin {
  let value: string | undefined;
  const listeners: ((origin: string) => void)[] = [];
  return {
    get: () => value,
    set(origin) {
      if (value !== undefined) return;
      value = origin;
      for (const f of listeners) f(origin);
    },
    onSet(f) {
      if (value === undefined) listeners.push(f);
      else f(value);
    },
  };
}
