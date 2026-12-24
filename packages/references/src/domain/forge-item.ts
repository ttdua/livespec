import { isOneOf } from "@livespec/contracts";
import { FORGE_ITEM_KINDS } from "./kinds.ts";
import type { Reference } from "./reference.ts";

export type ForgeItemRef = Readonly<{ kind: "issue" | "pull-request"; number: number }>;

const ITEM_NUMBER = /^[1-9]\d{0,8}$/;

/** The issue or pull request the reference names; undefined when it names none. */
export function forgeItemOf({ kind, id }: Reference): ForgeItemRef | undefined {
  if (!isOneOf(FORGE_ITEM_KINDS, kind) || !ITEM_NUMBER.test(id)) return undefined;
  return { kind, number: Number(id) };
}
