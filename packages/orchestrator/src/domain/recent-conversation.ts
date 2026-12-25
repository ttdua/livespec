import type { ChangeId } from "@livespec/contracts";
import type { ChatMessage } from "./message.ts";

/** A chat message and, for a user message, its current routing. */
export type ConversationLine = Readonly<{
  message: ChatMessage;
  routing?: Readonly<{ decision: "reply" | "command" | "attach" | "shape"; changeId?: ChangeId }>;
}>;

/** A turn is a user message and the orchestrator messages after it. */
export const RECENT_TURNS = 20;

/** The longest run of newest lines within `maxTokens` and `RECENT_TURNS`, newest first. */
function newestWithin(
  newestFirst: readonly ConversationLine[],
  maxTokens: number,
  cost: (line: ConversationLine) => number,
): readonly ConversationLine[] {
  const kept: ConversationLine[] = [];
  let tokens = 0;
  let turns = 0;
  for (const line of newestFirst) {
    tokens += cost(line);
    if (tokens > maxTokens || turns === RECENT_TURNS) break;
    if (line.message.author === "user") turns += 1;
    kept.push(line);
  }
  return kept;
}

/**
 * The lines of the recent conversation, oldest first. A line that does not fit is left out whole
 * with every older one, and so are orchestrator messages before the oldest kept user message, when
 * one is kept. When the newest line alone does not fit, it is returned alone with `shortenNewest`
 * set, and the caller shortens its text.
 */
export function recentConversation(
  newestFirst: readonly ConversationLine[],
  maxTokens: number,
  cost: (line: ConversationLine) => number,
): Readonly<{ lines: readonly ConversationLine[]; shortenNewest: boolean }> {
  const kept = newestWithin(newestFirst, maxTokens, cost);
  const [newest] = newestFirst;
  if (kept.length === 0) {
    return newest === undefined
      ? { lines: [], shortenNewest: false }
      : { lines: [newest], shortenNewest: true };
  }
  const oldestUser = kept.findLastIndex((line) => line.message.author === "user");
  const turns = oldestUser === -1 ? kept : kept.slice(0, oldestUser + 1);
  return { lines: turns.toReversed(), shortenNewest: false };
}
