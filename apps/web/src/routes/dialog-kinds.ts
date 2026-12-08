import { dev } from "$app/env";
import { registerDialogKinds } from "#lib/features/dialogs/index.ts";

/**
 * Registers every dialog kind of the app; runs on server and client, awaited once by the root
 * layout. No product kinds yet; the development-only fixture kind is dynamic so the production
 * build does not include it.
 */
export async function registerAppDialogKinds(): Promise<void> {
  if (dev) registerDialogKinds([(await import("#lib/features/dev-fixture/index.ts")).fixtureKind]);
}
