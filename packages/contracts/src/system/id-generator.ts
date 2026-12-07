import type { Id, IdKind } from "../kernel/ids.ts";
import type { IdGenerator } from "../ports/id-generator/port.ts";

/** Random-UUID adapter; the only place a real id is minted. */
export const systemIdGenerator: IdGenerator = {
  next: <K extends IdKind>(_kind: K): Id<K> => crypto.randomUUID() as Id<K>,
};
