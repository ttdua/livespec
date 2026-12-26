import { describe, expect, test } from "bun:test";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/chord/context";
import type { AssistantMessage } from "@earendil-works/pi-ai";
import { fauxAssistantMessage } from "@earendil-works/pi-ai/providers/faux";
import type { EntryRecord, HookApi } from "@earendil-works/pi-durable";
import { queuedNotices, readUnseenNotices } from "../../src/runtime/notices.ts";

const facts = (eventId: string) => ({ eventId, type: "change.started", ids: { change: "c1" } });

type Draft = Readonly<{
  kind: string;
  data?: unknown;
  head?: number;
  model?: readonly unknown[];
}>;

const notice = (eventId: string): Draft => ({ kind: "livespec.notice", data: facts(eventId) });
const context = (shown: string[], left: string[]): Draft => ({
  kind: "livespec.wake-context",
  data: { shown: shown.map(facts), left: left.map(facts) },
});
const answered = (stopReason: AssistantMessage["stopReason"] = "stop"): Draft => ({
  kind: "pi.assistant",
  model: [fauxAssistantMessage("ok", { stopReason })],
});
/** A summary that keeps the entries from `head` on and shows the notices `ids`. */
const summary = (head: number, ids: string[]): Draft => ({
  kind: "pi.compaction",
  head,
  model: [
    {
      role: "user",
      content: [{ type: "text", text: ids.map((id) => `Notice x. [${id}]`).join("\n") }],
    },
  ],
});

/** The raw history `drafts`, oldest first with ids from 1, served newest first in pages of 2. */
function history(drafts: readonly Draft[]): Pick<HookApi, "entries"> {
  const newestFirst = drafts.map((draft, i) => ({ ...draft, id: i + 1 })).toReversed();
  return {
    entries: async (_query, _limit, cursor) => {
      const from = cursor === undefined ? 0 : Number(cursor);
      const items = newestFirst.slice(from, from + 2) as unknown as EntryRecord[];
      const next = from + 2 < newestFirst.length ? from + 2 : undefined;
      return { items, ...(next === undefined ? {} : { next: next as never }) };
    },
  };
}

const unseen = async (...drafts: Draft[]) =>
  (await readUnseenNotices(history(drafts), ctx)).map((n) => n.eventId);

describe("unseen notices", () => {
  test("a notice no answered request held is unseen, oldest first", async () => {
    expect(await unseen(notice("a"), notice("b"))).toEqual(["a", "b"]);
    expect(await unseen(context(["a"], []), answered(), notice("b"))).toEqual(["b"]);
  });

  test("a queued notice placed before the context that carries it is held once", async () => {
    const drafts = [notice("a"), context(["a"], [])];
    expect(await unseen(...drafts)).toEqual(["a"]);
    expect(await unseen(...drafts, answered())).toEqual([]);
  });

  test("a failed or aborted request shows nothing", async () => {
    expect(await unseen(context(["a"], []), answered("error"), answered("aborted"))).toEqual(["a"]);
  });

  test("notices left out lead, and stay oldest first after a failed run", async () => {
    expect(await unseen(context(["a"], ["b"]), answered(), notice("c"))).toEqual(["b", "c"]);
    expect(await unseen(context(["a"], ["b"]), answered("error"), notice("c"))).toEqual([
      "a",
      "b",
      "c",
    ]);
  });

  test("a summary that replaces a notice keeps it seen only when it names it", async () => {
    // Ids: the context is 1, the notices 2 and 3; the summary keeps the entries from 3 on.
    const drafts = [context(["a"], []), notice("b"), notice("c"), summary(3, [])];
    expect(await unseen(...drafts, answered())).toEqual(["a", "b"]);
    expect(
      await unseen(
        context(["a"], []),
        notice("b"),
        notice("c"),
        summary(3, ["a", "b"]),
        answered(),
      ),
    ).toEqual([]);
  });

  test("a summary that names a left-out notice shows it", async () => {
    expect(await unseen(context([], ["a", "b"]), summary(1, ["a"]), answered())).toEqual(["b"]);
  });

  test("a later summary replaces the earlier one with all it showed", async () => {
    expect(
      await unseen(context([], []), notice("a"), summary(3, ["a"]), summary(3, []), answered()),
    ).toEqual(["a"]);
  });

  test("a later summary replaces the earlier one also when it keeps entries older than it", async () => {
    // The first summary (id 4) shows "a"; the second keeps the entries from 3 on, not the first summary.
    const drafts = [context([], []), notice("a"), answered("error"), summary(3, ["a"])];
    expect(await unseen(...drafts, summary(3, []), answered())).toEqual(["a"]);
  });

  test("before the first wake context nothing older than an answer is unseen", async () => {
    expect(await unseen(notice("a"), summary(2, []), answered(), notice("b"))).toEqual(["b"]);
  });

  test("without a wake context the notices an answered request held are not unseen", async () => {
    expect(await unseen(notice("a"), answered(), notice("b"), answered("error"))).toEqual(["b"]);
  });
});

describe("queued notices", () => {
  test("the notices among the queued writes, in queue order; other items are not notices", () => {
    const write = (id: number, entry: Record<string, unknown>) => ({ id, mode: "write", entry });
    const items = [
      write(1, { kind: "livespec.notice", data: facts("a") }),
      { id: 2, mode: "steer", content: "hello" },
      write(3, { kind: "livespec.wake-context", data: { shown: [], left: [] } }),
      write(4, { kind: "livespec.notice", data: facts("b") }),
    ] as unknown as Parameters<typeof queuedNotices>[0];
    expect(queuedNotices(items)).toEqual([facts("a"), facts("b")]);
  });
});
