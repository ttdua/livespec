import type { Scope } from "@livespec/di";

const KEY = Symbol.for("livespec.app");
type Holder = { [KEY]?: Scope };

/** Stores the app scope process-wide (shared across bundled module copies). */
export function installApp(scope: Scope): void {
  (globalThis as Holder)[KEY] = scope;
}

export function currentApp(): Scope | undefined {
  return (globalThis as Holder)[KEY];
}

export function uninstallApp(): void {
  delete (globalThis as Holder)[KEY];
}
