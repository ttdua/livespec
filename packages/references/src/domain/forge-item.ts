import { isOneOf } from "@livespec/contracts";
import { FORGE_ITEM_KINDS } from "./kinds.ts";
import type { Reference } from "./reference.ts";

export type ForgeItemRef = Readonly<{ kind: "issue" | "pull-request"; number: number }>;

/** The largest number an issue or pull request reference can name. */
export const MAX_FORGE_ITEM_NUMBER = 999_999_999;

const ITEM_NUMBER = /^[1-9]\d*$/;

/** The issue or pull request the reference names; undefined when it names none. */
export function forgeItemOf({ kind, id }: Reference): ForgeItemRef | undefined {
  if (!isOneOf(FORGE_ITEM_KINDS, kind) || !ITEM_NUMBER.test(id)) return undefined;
  const number = Number(id);
  return number > MAX_FORGE_ITEM_NUMBER ? undefined : { kind, number };
}
