import { idOf, type Id, type IdKind } from "../kernel/ids.ts";
import type { IdGenerator } from "../ports/id-generator/port.ts";

/** Time-ordered UUIDv7 adapter; the only place a real id is minted. */
export const systemIdGenerator: IdGenerator = {
  next: <K extends IdKind>(kind: K): Id<K> => idOf(kind, Bun.randomUUIDv7()),
};
