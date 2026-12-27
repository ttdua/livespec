import { afterEach, describe, expect, test } from "bun:test";
import { noopLogger } from "@livespec/contracts/fakes";
import { P1, setupOrchestrator, type OrchestratorTestbed } from "@livespec/orchestrator/testing";
import {
  anchorOf,
  isFollowing,
  missedPages,
  NEWEST_PAGE,
  newerThan,
  olderThan,
  pageKey,
  type PageWindow,
  WINDOW_PAGES,
  withNewer,
  withOlder,
} from "../../../apps/web/src/lib/features/chat/domain/window.ts";
import type {
  ChatPageView,
  PagePosition,
} from "../../../apps/web/src/lib/features/chat/domain/views.ts";
import {
  type ChatService,
  createChatService,
} from "../../../apps/web/src/lib/features/chat/server/chat.service.ts";

let orch: OrchestratorTestbed | undefined;
afterEach(async () => {
  await orch?.dispose();
  orch = undefined;
});

const unused = () => Promise.reject(new Error("not used by message reads"));

/** A chat service on a real store holding the messages `m1` to `m<count>`. */
async function chatOf(count: number): Promise<ChatService> {
  orch = await setupOrchestrator();
  for (let i = 1; i <= count; i += 1) {
    await orch.chat.insert({
      projectId: P1,
      author: "user",
      text: `m${i}`,
      references: [],
      widgets: [],
      key: `k${i}`,
      at: new Date(i),
    });
  }
  return createChatService({
    orchestrator: orch.service,
    requests: { listWaiting: unused },
    changes: { listChanges: unused },
    shapings: { listShapings: unused },
    search: { search: unused },
    forge: { forProject: unused },
    logger: noopLogger,
  });
}

async function read(service: ChatService, at: PagePosition): Promise<ChatPageView> {
  const page = await service.messages(P1, at);
  if (!page.ok) throw new Error(`unexpected ${page.error.code}`);
  return page.value;
}

const numbersOf = (page: ChatPageView): number[] =>
  page.entries.map((e) => Number(e.message.text.slice(1)));

describe("page window over a chat", () => {
  test.each([1000, 60, 31, 30, 1])("Chat of 1 000 messages end to end (%i)", async (count) => {
    const service = await chatOf(count);
    const pages = new Map<string, ChatPageView>();
    const seen = new Set<number>();
    const load = async (at: PagePosition) => {
      pages.set(pageKey(at), await read(service, at));
    };
    const loaded = (at: PagePosition | undefined) => pages.get(pageKey(at!));
    const show = (window: PageWindow) => {
      expect(window.length).toBeLessThanOrEqual(WINDOW_PAGES);
      const numbers = window.flatMap((at) => numbersOf(loaded(at)!));
      expect(numbers).toEqual(numbers.map((_, i) => numbers[0]! - i));
      for (const n of numbers) seen.add(n);
    };

    let window: PageWindow = [NEWEST_PAGE];
    await load(NEWEST_PAGE);
    show(window);
    const anchor = anchorOf(loaded(NEWEST_PAGE)!);
    await load(anchor);
    window = [anchor];
    show(window);
    for (let at = olderThan(loaded(window.at(-1))); at; at = olderThan(loaded(window.at(-1)))) {
      await load(at);
      window = withOlder(window, at);
      show(window);
    }
    expect(numbersOf(loaded(window.at(-1))!).at(-1)).toBe(1);
    for (let at = newerThan(loaded(window[0])); at; at = newerThan(loaded(window[0]))) {
      await load(at);
      window = withNewer(window, at);
      show(window);
    }

    expect(seen.size).toBe(count);
    expect(numbersOf(loaded(window[0])!)[0]).toBe(count);
  });

  test("the anchored newest page holds the same messages", async () => {
    const service = await chatOf(45);
    const first = await read(service, NEWEST_PAGE);
    const anchored = await read(service, anchorOf(first));
    expect(anchored.entries).toEqual(first.entries);
    expect(anchored.next).toBe(first.next);
  });
});

describe("page window", () => {
  const at = (cursor: string): PagePosition => ({ cursor, direction: "older" });
  const four = [at("a"), at("b"), at("c"), at("d")];
  const five = [...four, at("e")];

  test("withOlder drops the newest page above 5", () => {
    expect(withOlder(five, at("f"))).toEqual([...five.slice(1), at("f")]);
    expect(withOlder(four, at("e"))).toEqual(five);
  });

  test("withNewer drops the oldest page above 5", () => {
    expect(withNewer(five, at("z"))).toEqual([at("z"), ...four]);
    expect(withNewer(four, at("z"))).toEqual([at("z"), ...four]);
  });

  test("only the newest page alone is following", () => {
    expect(isFollowing([NEWEST_PAGE])).toBe(true);
    expect(isFollowing([{ direction: "newer" }])).toBe(false);
    expect(isFollowing([NEWEST_PAGE, at("a")])).toBe(false);
  });

  test("an end without a page or a further position leads nowhere", () => {
    expect(olderThan(undefined)).toBeUndefined();
    expect(newerThan(undefined)).toBeUndefined();
    expect(olderThan({ entries: [], previous: "p" })).toBeUndefined();
    expect(newerThan({ entries: [], next: "n" })).toBeUndefined();
  });

  test("missedPages keeps the wanted positions that were not named", () => {
    expect(missedPages([at("a"), NEWEST_PAGE], [{ cursor: "a" }, at("b"), {}])).toEqual([at("b")]);
    expect(missedPages([NEWEST_PAGE], [{ direction: "newer" }])).toEqual([{ direction: "newer" }]);
  });
});
