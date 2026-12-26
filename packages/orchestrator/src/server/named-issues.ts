import { forgeItemsOf } from "../domain/forge-items.ts";
import type { ChatMessage } from "../domain/message.ts";

export const NAMED_ISSUES_MAX = 20;

/** True when each number is an issue chip of the message. */
export function chipsHold(message: ChatMessage, issues: readonly number[]): boolean {
  const chips = forgeItemsOf(message.references).filter((item) => item.kind === "issue");
  return issues.every((issue) => chips.some((chip) => chip.number === issue));
}
