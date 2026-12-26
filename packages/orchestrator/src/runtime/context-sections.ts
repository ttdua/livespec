import { renderDataBlock } from "@livespec/prompts";
import type { RedirectTarget } from "../domain/clarification.ts";
import { estimateTokens, shorten } from "../domain/context-budget.ts";
import type { ChatMessage } from "../domain/message.ts";
import { recentConversation, type ConversationLine } from "../domain/recent-conversation.ts";
import { fitStatus, type StatusSnapshot } from "../domain/status-snapshot.ts";
import type { NoticeFacts } from "../domain/texts.ts";
import type { ConversationFacts } from "../server/context-facts.ts";
import { noticeLine } from "./notices.ts";

const MAX_QUESTIONS = 10;

const EMPTY_BLOCK = renderDataBlock({ source: "", content: "" });
const BEFORE_CONTENT = EMPTY_BLOCK.indexOf("\n") + 1;
const AFTER_CONTENT = EMPTY_BLOCK.length - BEFORE_CONTENT;

/** `text` as a data block holds it, so that measuring it counts what the model receives. */
function inert(text: string): string {
  const block = renderDataBlock({ source: "", content: text });
  return block.slice(BEFORE_CONTENT, block.length - AFTER_CONTENT);
}

const blockOf = (source: string, lines: readonly string[]): string =>
  renderDataBlock({ source, content: lines.join("\n") });

/** Tokens left for the content of a block of `source` within `maxTokens`. */
const roomIn = (source: string, maxTokens: number): number =>
  maxTokens - estimateTokens(blockOf(source, []));

/** The largest `n` up to `count` that `fits`, for a `fits` that holds up to some `n`. */
function mostThatFit(count: number, fits: (n: number) => boolean): number {
  let low = 0;
  let high = count;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (fits(middle)) low = middle;
    else high = middle - 1;
  }
  return low;
}

function choiceText(choice: RedirectTarget): string {
  if (choice.decision === "reply") return "reply";
  if (choice.decision === "attach") return `attach change ${choice.changeId}`;
  return "shapingId" in choice
    ? `shape shaping ${choice.shapingId}`
    : `shape new ${JSON.stringify(choice.title)}`;
}

type AskedQuestion = ConversationFacts["questions"][number];

function questionLines({ question, asked }: AskedQuestion, askedText: string): readonly string[] {
  const choices = question.question?.choices.map(choiceText) ?? [];
  return [
    `question ${question.id}: ${inert(question.text)}`,
    `choices: ${inert(choices.join("; "))}`,
    `message ${asked.id}: ${askedText}`,
  ];
}

/**
 * The open questions, newest first: at most ten, fewer when they exceed `maxTokens`, with the number
 * of the others. The newest is always shown, its message shortened when needed.
 */
export function questionsSection(
  questions: ConversationFacts["questions"],
  maxTokens: number,
): string | undefined {
  const [newest] = questions;
  if (newest === undefined) return undefined;
  const source = "open-questions";
  const rest = (shown: number): readonly string[] =>
    shown === questions.length
      ? []
      : [`${questions.length - shown} more open questions are not shown.`];
  const block = (shown: number) =>
    blockOf(source, [
      ...questions.slice(0, shown).flatMap((q) => questionLines(q, inert(q.asked.text))),
      ...rest(shown),
    ]);
  const shown = mostThatFit(
    Math.min(questions.length, MAX_QUESTIONS),
    (n) => estimateTokens(block(n)) <= maxTokens,
  );
  if (shown > 0) return block(shown);
  const bare = blockOf(source, [...questionLines(newest, ""), ...rest(1)]);
  const askedText = shorten(inert(newest.asked.text), maxTokens - estimateTokens(bare));
  return blockOf(source, [...questionLines(newest, askedText), ...rest(1)]);
}

const threadText = ({ thread }: ChatMessage): string =>
  thread === undefined ? "" : `, thread ${thread.kind} ${thread.id}`;

function routingText(routing: ConversationLine["routing"]): string {
  if (routing === undefined) return "";
  const change = routing.changeId === undefined ? "" : ` change ${routing.changeId}`;
  const issues = routing.issues?.map((issue) => ` #${issue}`).join("") ?? "";
  return `, routed ${routing.decision}${change}${issues}`;
}

const lineHead = ({ message, routing }: ConversationLine): string =>
  `${message.id} ${message.author}${threadText(message)}${routingText(routing)}: `;

const lineText = (line: ConversationLine): string => `${lineHead(line)}${inert(line.message.text)}`;

/** The newest chat lines within `maxTokens`, oldest first, from lines given newest first. */
export function conversationSection(
  lines: ConversationFacts["lines"],
  maxTokens: number,
): string | undefined {
  const source = "recent-conversation";
  const recent = recentConversation(lines, roomIn(source, maxTokens), (line) =>
    estimateTokens(`${lineText(line)}\n`),
  );
  const [newest] = recent.lines;
  if (newest === undefined) return undefined;
  if (!recent.shortenNewest) return blockOf(source, recent.lines.map(lineText));
  const head = lineHead(newest);
  const text = shorten(
    inert(newest.message.text),
    maxTokens - estimateTokens(blockOf(source, [head])),
  );
  return blockOf(source, [`${head}${text}`]);
}

/** The status snapshot within `maxTokens`; undefined without a project or when nothing fits. */
export function statusSection(
  snapshot: StatusSnapshot | undefined,
  maxTokens: number,
): string | undefined {
  if (snapshot === undefined) return undefined;
  const source = "project-status";
  const { lines } = fitStatus(
    {
      project: inert(snapshot.project),
      open: snapshot.open.map((item) => ({ ...item, title: inert(item.title) })),
      closed: snapshot.closed.map((item) => ({ ...item, name: inert(item.name) })),
    },
    roomIn(source, maxTokens),
  );
  return lines.length === 0 ? undefined : blockOf(source, lines);
}

/**
 * The oldest notices within `maxTokens` with the number of the others, from notices given oldest
 * first; `shown` and `left` split them.
 */
export function noticesSection(
  notices: readonly NoticeFacts[],
  maxTokens: number,
): Readonly<{
  text: string | undefined;
  shown: readonly NoticeFacts[];
  left: readonly NoticeFacts[];
}> {
  if (notices.length === 0) return { text: undefined, shown: [], left: [] };
  const lines = notices.map(noticeLine);
  const block = (shown: number) =>
    blockOf("notices", [
      ...lines.slice(0, shown),
      ...(shown === lines.length ? [] : [`${lines.length - shown} more notices are not shown.`]),
    ]);
  const shown = mostThatFit(lines.length, (n) => estimateTokens(block(n)) <= maxTokens);
  return { text: block(shown), shown: notices.slice(0, shown), left: notices.slice(shown) };
}
