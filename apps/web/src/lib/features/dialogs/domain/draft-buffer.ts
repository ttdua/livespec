import * as v from "valibot";
export type DraftEntry<T> = Readonly<{ key: string; value: T }>;

/** The one draft edit waiting to be saved; edits to another key must not drop it. */
export class DraftBuffer<T> {
  #pending: DraftEntry<T> | undefined;

  /** Holds `value` for `key`; returns the pending entry of another key, which must be saved now. */
  set(key: string, value: T): DraftEntry<T> | undefined {
    const displaced = this.#pending?.key === key ? undefined : this.#pending;
    this.#pending = { key, value };
    return displaced;
  }

  /** The pending entry, which is no longer pending. */
  take(): DraftEntry<T> | undefined {
    const pending = this.#pending;
    this.#pending = undefined;
    return pending;
  }

  drop(): void {
    this.#pending = undefined;
  }
}

/** The stored draft when it matches `schema`; a value that fails it reads as no draft. */
export function readStoredDraft<T>(
  schema: v.GenericSchema<unknown, T>,
  stored: unknown,
): T | undefined {
  const parsed = v.safeParse(schema, stored);
  return parsed.success ? parsed.output : undefined;
}
