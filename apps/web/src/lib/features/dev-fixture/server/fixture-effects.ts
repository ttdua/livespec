import type { Clock } from "@livespec/contracts";
import type { Store } from "#lib/server/composition/tokens.ts";
import type { EffectHandlerContribution } from "#lib/server/composition/wire-effects.ts";

/** Kind of the dev fixture effect: its handler succeeds, so a retry turns a seeded failure `done`. */
export const fixtureEffectKind = "fixture.effect";

export const fixtureEffectContribution: EffectHandlerContribution = {
  module: "dev-fixture",
  handlers: () => ({ [fixtureEffectKind]: async () => {} }),
};

/** Dev-only insert of a `failed` fixture effect, as three failed attempts would leave it. */
export async function seedFailedEffect(
  db: Pick<Store, "insertInto">,
  clock: Clock,
  input: { readonly key: string; readonly lastError: string },
): Promise<void> {
  const now = clock.now().getTime();
  await db
    .insertInto("store_effects")
    .values({
      kind: fixtureEffectKind,
      idempotency_key: input.key,
      payload: "{}",
      state: "failed",
      consecutive_failures: 3,
      next_attempt_at: now,
      last_error: input.lastError,
      created_at: now,
      updated_at: now,
    })
    .execute();
}

/** Dev-only delete of every fixture effect. */
export async function resetFixtureEffects(db: Pick<Store, "deleteFrom">): Promise<void> {
  await db.deleteFrom("store_effects").where("kind", "=", fixtureEffectKind).execute();
}
