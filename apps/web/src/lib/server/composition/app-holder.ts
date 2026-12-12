import type { Scope } from "@livespec/di";

declare global {
  // `var` is the only way to type a globalThis property
  var __livespecApp: Scope | undefined;
}

/** Stores the app scope process-wide (shared across bundled module copies). */
export function installApp(scope: Scope): void {
  globalThis.__livespecApp = scope;
}

export function currentApp(): Scope | undefined {
  return globalThis.__livespecApp;
}

export function uninstallApp(): void {
  globalThis.__livespecApp = undefined;
}
