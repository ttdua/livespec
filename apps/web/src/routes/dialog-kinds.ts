/**
 * Registers every dialog kind of the app; runs on server and client, awaited once by the root
 * layout. No product kinds yet. Task 9 adds the dev-only fixture kind here:
 * `if (dev) registerDialogKinds([(await import("#lib/features/dev-fixture/index.ts")).fixtureKind])`.
 */
export async function registerAppDialogKinds(): Promise<void> {}
