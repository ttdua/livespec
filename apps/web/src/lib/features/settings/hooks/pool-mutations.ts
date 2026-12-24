import { tick } from "svelte";
import { createMutationCover } from "#lib/shared/domain/mutation-cover.ts";
import { isStale } from "#lib/shared/domain/stamp.ts";

/** The key every pool form shares: one cover for both sides of the pools. */
const POOLS = "pools";

/**
 * The commands of the pool forms: their responses carry the refreshed view, so live versions that
 * arrive meanwhile wait for the release and are compared then.
 */
export const poolMutations = createMutationCover<void>((release) => void tick().then(release));

/** Calls `listener` when the last running pool mutation ends; returns the unsubscribe. */
export const onPoolsReleased = (listener: () => void): (() => void) =>
  poolMutations.onRelease(POOLS, listener);

export type EnhancedForm = {
  readonly element: Pick<HTMLFormElement, "isConnected" | "reset">;
  submit(): PromiseLike<boolean>;
};

/**
 * Submits a pool form under the cover and, after a save, resets it to the saved values. Resolves
 * with whether the save was accepted; a refused form keeps what was typed.
 */
export async function submitPoolForm(form: EnhancedForm): Promise<boolean> {
  const saved = await poolMutations.run(
    POOLS,
    async () => form.submit(),
    () => undefined,
  );
  if (!saved) return false;
  await tick();
  if (form.element.isConnected) form.element.reset();
  return true;
}

type PoolForm = { enhance(callback: (form: EnhancedForm) => Promise<void>): unknown };

/**
 * Makes `form` submit through `submitPoolForm`, calling `saved` after an accepted save, and returns
 * the same instance.
 */
export function coveredForm<F extends PoolForm>(form: F, saved?: () => void): F {
  form.enhance(async (instance) => {
    if (await submitPoolForm(instance)) saved?.();
  });
  return form;
}

export type StampedQuery = PromiseLike<{ readonly version: string }> & {
  refresh(): Promise<void>;
};

/**
 * Reads `query` again when its view is behind `live`, unless a pool mutation is covering. A failed
 * read resolves too: the page boundary shows it and the next version retries.
 */
export async function refreshBehind(query: StampedQuery, live: string): Promise<void> {
  if (poolMutations.covered(POOLS)) return;
  const view = await Promise.resolve(query).catch(() => undefined);
  if (view === undefined || poolMutations.covered(POOLS)) return;
  if (isStale(view.version, live)) await query.refresh().catch(() => undefined);
}
