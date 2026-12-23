import { idOf, type Id, type IdKind } from "../../../src/kernel/ids.ts";
import type { IdGenerator } from "../../../src/ports/id-generator/port.ts";

/** Generates `<kind>-1`, `<kind>-2`, … counted per kind. */
export class SequentialIdGenerator implements IdGenerator {
  readonly #counters = new Map<IdKind, number>();

  next<K extends IdKind>(kind: K): Id<K> {
    const n = (this.#counters.get(kind) ?? 0) + 1;
    this.#counters.set(kind, n);
    return idOf(kind, `${kind}-${n}`);
  }
}
