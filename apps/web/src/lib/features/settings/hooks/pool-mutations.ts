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
  /** Holds `gone` when the edited entry no longer exists; such a submission saved nothing. */
  readonly result?: { readonly gone?: string } | undefined;
};

/**
 * Submits a pool form under the cover and, after a save, resets it to the saved values. Resolves
 * with whether the save was accepted; a refused form, or one whose entry is gone, keeps what was
 * typed.
 */
export async function submitPoolForm(form: EnhancedForm): Promise<boolean> {
  const accepted = await poolMutations.run(
    POOLS,
    async () => form.submit(),
    () => undefined,
  );
  if (!accepted || form.result?.gone !== undefined) return false;
  await tick();
  if (form.element.isConnected) form.element.reset();
  return true;
}

type PoolForm = { enhance(callback: (form: EnhancedForm) => Promise<void>): unknown };

type Outcomes = {
  /** Called when the values were taken and before they are sent; `false` sends nothing. */
  readonly before?: () => boolean;
  readonly saved?: () => void;
  /** Receives the message of a refusal because the entry no longer exists. */
  readonly gone?: (message: string) => void;
};

/**
 * Makes `form` submit through `submitPoolForm`, reporting an accepted save or a gone entry, and
 * returns the same instance.
 */
export function coveredForm<F extends PoolForm>(
  form: F,
  { before, saved, gone }: Outcomes = {},
): F {
  form.enhance(async (instance) => {
    if (before?.() === false) return;
    const accepted = await submitPoolForm(instance);
    const message = instance.result?.gone;
    if (accepted) saved?.();
    else if (message !== undefined) gone?.(message);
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
