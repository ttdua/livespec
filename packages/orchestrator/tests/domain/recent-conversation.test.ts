import { expect, test } from "bun:test";
import type { ProjectId } from "@livespec/contracts";
import type { ChatAuthor } from "../../src/domain/message.ts";
import {
  recentConversation,
  RECENT_TURNS,
  type ConversationLine,
} from "../../src/domain/recent-conversation.ts";

const line = (seq: number, author: ChatAuthor): ConversationLine => ({
  message: {
    id: `msg-${seq}`,
    projectId: "p1" as ProjectId,
    seq,
    author,
    text: "hello",
    at: new Date(0),
    references: [],
    widgets: [],
  },
});
const ids = (lines: readonly ConversationLine[]) => lines.map((l) => l.message.id);
const one = () => 1;

test("Newest turns are kept", () => {
  const oldestFirst = Array.from({ length: 60 }, (_, i) =>
    line(i + 1, i % 2 === 0 ? "user" : "orchestrator"),
  );
  const picked = recentConversation(oldestFirst.toReversed(), 1000, one);
  expect(RECENT_TURNS).toBe(20);
  expect(ids(picked.lines)).toEqual(ids(oldestFirst.slice(20)));
  expect(picked.lines[0]?.message.author).toBe("user");
  expect(picked.shortenNewest).toBe(false);
});

test("Older messages are left out whole", () => {
  const newestFirst = [
    line(5, "orchestrator"),
    line(4, "user"),
    line(3, "orchestrator"),
    line(2, "user"),
    line(1, "orchestrator"),
  ];
  const costs: Record<string, number> = { "msg-2": 9 };
  const picked = recentConversation(newestFirst, 10, (l) => costs[l.message.id] ?? 1);
  expect(ids(picked.lines)).toEqual(["msg-3", "msg-4", "msg-5"]);
  expect(picked.shortenNewest).toBe(false);
});

test("Newest message alone is too large", () => {
  const newestFirst = [line(2, "orchestrator"), line(1, "user")];
  const picked = recentConversation(newestFirst, 10, (l) => (l.message.seq === 2 ? 11 : 1));
  expect(ids(picked.lines)).toEqual(["msg-2"]);
  expect(picked.shortenNewest).toBe(true);
});

test("orchestrator messages before the oldest kept user message stay when they fit", () => {
  const newestFirst = [
    line(4, "orchestrator"),
    line(3, "user"),
    line(2, "orchestrator"),
    line(1, "user"),
  ];
  expect(ids(recentConversation(newestFirst, 3, one).lines)).toEqual(["msg-2", "msg-3", "msg-4"]);
});

test("no message gives no line", () => {
  expect(recentConversation([], 10, one)).toEqual({ lines: [], shortenNewest: false });
});
