import type { DeciderErrorCode, DomainError, Result } from "@livespec/contracts";
import type { DeciderEntry } from "../domain/entry.ts";

export type WalkResult<T> = {
  readonly entry?: string;
  readonly value?: T;
  readonly failed: string[];
};

/**
 * Asks each entry once, in order, and stops at the first `ok`. Failed entries are
 * collected in order; the answer is not validated here.
 */
export async function walk<T>(
  order: readonly DeciderEntry[],
  ask: (entry: DeciderEntry) => Promise<Result<T, DomainError<DeciderErrorCode>>>,
): Promise<WalkResult<T>> {
  const failed: string[] = [];
  for (const entry of order) {
    const result = await ask(entry);
    if (result.ok) return { entry: entry.id, value: result.value, failed };
    failed.push(entry.id);
  }
  return { failed };
}
