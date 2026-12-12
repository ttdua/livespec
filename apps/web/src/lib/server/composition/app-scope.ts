import type { Scope } from "@livespec/di";
import { currentApp, uninstallApp } from "./app-holder.ts";

declare global {
  // `var` is the only way to type a globalThis property.
  var __livespecAppDev: Promise<Scope> | undefined;
  var __livespecAppDevComposer: (() => Promise<Scope>) | undefined;
}

/** Registers the dev-only composer, run lazily once; the hooks call it in dev only. */
export function setDevComposer(fn: () => Promise<Scope>): void {
  globalThis.__livespecAppDevComposer = fn;
}

/**
 * The app-lifetime scope: the installed app or, in dev, the lazily composed dev app. Live queries
 * use it because the request scope is disposed once kit returns the streaming response.
 */
export async function appScope(): Promise<Scope> {
  const app = currentApp();
  if (app !== undefined) return app;
  const compose = globalThis.__livespecAppDevComposer;
  if (compose === undefined) throw new Error("App container is not installed");
  globalThis.__livespecAppDev ??= compose();
  return globalThis.__livespecAppDev;
}

/** Clears installed and dev state; tests only. */
export function resetAppScopeForTest(): void {
  uninstallApp();
  globalThis.__livespecAppDev = undefined;
  globalThis.__livespecAppDevComposer = undefined;
}
