import type { PageOf, PendingCursor } from "../ports.ts";

/** Messages a restart sweep reads and confirms at once ("pages of at most 100 messages"). */
export const SWEEP_PAGE = 100;

/** Reads pages with `read` from the start and hands each non-empty page to `handle`, in order. */
export async function forEachPage<T>(
  read: (after?: PendingCursor) => Promise<PageOf<T>>,
  handle: (items: readonly T[]) => Promise<void>,
): Promise<void> {
  let after: PendingCursor | undefined;
  do {
    const page = await read(after);
    if (page.items.length > 0) await handle(page.items);
    after = page.next;
  } while (after !== undefined);
}
