import type { ChangeId, InputId } from "@livespec/contracts";
import type { ChatMessage } from "./message.ts";

/** A chat message and, for a user message, its current routing. */
export type ConversationLine = Readonly<{
  message: ChatMessage;
  routing?: Readonly<{
    decision: "reply" | "command" | "attach" | "shape";
    changeId?: ChangeId;
    inputId?: InputId;
    issues?: readonly number[];
  }>;
}>;

/** A turn is a user message and the orchestrator messages after it. */
export const RECENT_TURNS = 20;

/**
 * The newest lines within `maxTokens` and `RECENT_TURNS`, oldest first. A line that does not fit is
 * left out whole with every older one. When the newest line alone does not fit, it is returned
 * alone with `shortenNewest` set, and the caller shortens its text.
 */
export function recentConversation(
  newestFirst: readonly ConversationLine[],
  maxTokens: number,
  cost: (line: ConversationLine) => number,
): Readonly<{ lines: readonly ConversationLine[]; shortenNewest: boolean }> {
  const kept: ConversationLine[] = [];
  let tokens = 0;
  let turns = 0;
  for (const line of newestFirst) {
    tokens += cost(line);
    if (tokens > maxTokens || turns === RECENT_TURNS) break;
    if (line.message.author === "user") turns += 1;
    kept.push(line);
  }
  const [newest] = newestFirst;
  if (kept.length === 0 && newest !== undefined) return { lines: [newest], shortenNewest: true };
  return { lines: kept.toReversed(), shortenNewest: false };
}
