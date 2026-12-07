import type { Id, IdKind } from "../../kernel/ids.ts";

/** Source of new identifiers. Adapter: `systemIdGenerator`; fake: `SequentialIdGenerator`. */
export interface IdGenerator {
  next<K extends IdKind>(kind: K): Id<K>;
}
