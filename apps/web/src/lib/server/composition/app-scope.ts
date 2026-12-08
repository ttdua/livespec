import type { Scope } from "@livespec/di";
import { currentApp, uninstallApp } from "./app-holder.ts";

const DEV_KEY = Symbol.for("livespec.app.dev");
const COMPOSER_KEY = Symbol.for("livespec.app.dev-composer");
type DevHolder = { [DEV_KEY]?: Promise<Scope>; [COMPOSER_KEY]?: () => Promise<Scope> };
const holder = (): DevHolder => globalThis as DevHolder;

/** Registers the dev-only composer, run lazily once; the hooks call it in dev only. */
export function setDevComposer(fn: () => Promise<Scope>): void {
  holder()[COMPOSER_KEY] = fn;
}

/**
 * The app-lifetime scope: the installed app or, in dev, the lazily composed dev app. Live queries
 * use it because the request scope is disposed once kit returns the streaming response.
 */
export async function appScope(): Promise<Scope> {
  const app = currentApp();
  if (app !== undefined) return app;
  const h = holder();
  const compose = h[COMPOSER_KEY];
  if (compose === undefined) throw new Error("App container is not installed");
  h[DEV_KEY] ??= compose();
  return h[DEV_KEY];
}

/** Clears installed and dev state; tests only. */
export function resetAppScopeForTest(): void {
  uninstallApp();
  const h = holder();
  delete h[DEV_KEY];
  delete h[COMPOSER_KEY];
}
