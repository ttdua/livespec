import { describe, expect, test } from "bun:test";
import { formatChip } from "@livespec/references";
import {
  composerNodes,
  nodeLength,
} from "../../../apps/web/src/lib/features/chat/domain/composer-nodes.ts";
import { mergeEntries, nextCursor } from "../../../apps/web/src/lib/features/chat/domain/pages.ts";
import { messageTime } from "../../../apps/web/src/lib/features/chat/domain/time.ts";
import { cardKind } from "../../../apps/web/src/lib/features/chat/domain/cards.ts";
import {
  forgeItems,
  refItems,
} from "../../../apps/web/src/lib/features/chat/domain/picker-items.ts";
import { refreshableRefs } from "../../../apps/web/src/lib/features/chat/domain/refresh-refs.ts";
import {
  routingOfChoice,
  withRouting,
} from "../../../apps/web/src/lib/features/chat/domain/redirect.ts";
import {
  atBottom,
  showNewMessages,
} from "../../../apps/web/src/lib/features/chat/domain/scroll.ts";
import type { ChatEntryView } from "../../../apps/web/src/lib/features/chat/domain/views.ts";

const entry = (id: string, text: string, routed = true): ChatEntryView => ({
  message: { id, author: "user", text, at: "2026-01-01T00:00:00.000Z", widgets: [] },
  ...(routed ? { routing: { current: { decision: "reply", at: "t" }, history: [] } } : {}),
});

describe("redirect override", () => {
  const page = { entries: [entry("m1", "a"), entry("m2", "b", false)] };

  test("the routed message shows the new routing and the old one in its history", () => {
    const to = routingOfChoice({ decision: "attach", changeId: "c1" }, "now");
    const next = withRouting(page, "m1", to);
    expect(next.entries[0]?.routing).toEqual({
      current: { decision: "attach", changeId: "c1", at: "now" },
      history: [{ decision: "reply", at: "t" }],
    });
    expect(next.entries[1]).toBe(page.entries[1]);
  });

  test("an unrouted or unknown message leaves the page as it is", () => {
    const to = routingOfChoice({ decision: "reply" }, "now");
    expect(withRouting(page, "m2", to)).toBe(page);
    expect(withRouting(page, "zz", to)).toBe(page);
  });
});

describe("refreshable references", () => {
  test("every livespec reference once; forge chips are left out", () => {
    const cap = formatChip("cap", { kind: "requirement", id: "q1", version: 1 });
    const issue = formatChip("#12 x", { kind: "issue", id: "12", version: 1 });
    const refs = refreshableRefs([entry("m1", `${cap} ${issue} ${cap}`)]);
    expect(refs.filter((r) => r === "ref:requirement/q1@1")).toHaveLength(1);
    expect(refs.some((r) => r.includes("issue"))).toBe(false);
  });
});

describe("picker rows", () => {
  test("a forge hit becomes a #<n> row and a chip", () => {
    const [row] = forgeItems([
      { number: 30, kind: "pull-request", title: "Add header", state: "open" },
    ]);
    expect(row).toMatchObject({ kind: "PR", detail: "#30", chipLabel: "#30 Add header" });
    expect(row?.reference).toEqual({ kind: "pull-request", id: "30", version: 1 });
  });

  test("a reference hit keeps its kind, path and state; a broken one is dropped", () => {
    const rows = refItems([
      {
        kind: "request",
        title: "Define gate",
        path: "p",
        state: "open",
        reference: "ref:request/r1@2",
      },
      { kind: "x", title: "bad", path: "", state: "", reference: "nope" },
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: "request", detail: "p", chipLabel: "Define gate" });
  });
});

describe("cards and scroll", () => {
  test("which card shows a kind", () => {
    expect(cardKind({ kind: "change", id: "c", version: 1 })).toBe("change");
    expect(cardKind({ kind: "request", id: "r", version: 1 })).toBe("request");
    expect(cardKind({ kind: "pull-request", id: "1", version: 1 })).toBe("forge");
    expect(cardKind({ kind: "unit", id: "u", version: 1 })).toBe("chip");
  });

  test("the control shows when a newer message arrived off the bottom", () => {
    expect(atBottom({ scrollTop: 90, clientHeight: 100, scrollHeight: 200 })).toBe(true);
    expect(atBottom({ scrollTop: 0, clientHeight: 100, scrollHeight: 200 })).toBe(false);
    expect(showNewMessages(false, "m2", "m1")).toBe(true);
    expect(showNewMessages(true, "m2", "m1")).toBe(false);
    expect(showNewMessages(false, "m1", "m1")).toBe(false);
  });
});

describe("composer nodes", () => {
  const chip = formatChip("a]b", { kind: "requirement", id: "q1", version: 1 });

  test("text, chips and line breaks keep the stored length", () => {
    const text = `see ${chip}\nnext line\n\n`;
    const nodes = composerNodes(text);
    expect(nodes.reduce((n, node) => n + nodeLength(node), 0)).toBe(text.length);
    expect(nodes.map((n) => n.kind)).toEqual(["text", "chip", "br", "text", "br", "br"]);
    expect(nodes[1]).toEqual({ kind: "chip", label: "a]b", raw: chip });
  });

  test("a broken chip stays text", () => {
    expect(composerNodes("@[x](ref:widget/w@1)")).toEqual([
      { kind: "text", text: "@[x](ref:widget/w@1)" },
    ]);
    expect(composerNodes("")).toEqual([]);
  });
});

describe("paging", () => {
  const e = (id: string) => entry(id, id);
  test("a first page that moved on leaves no gap before the older page", () => {
    // m5..m3 were the first page; m6 arrived, so the first page is now m6..m4 and the older page starts at m2.
    const first = { entries: [e("m6"), e("m5"), e("m4")], next: "c4" };
    const carry = [e("m5"), e("m4"), e("m3")];
    const older = [{ entries: [e("m2"), e("m1")] }];
    expect(mergeEntries(first, carry, older).map((x) => x.message.id)).toEqual([
      "m6",
      "m5",
      "m4",
      "m3",
      "m2",
      "m1",
    ]);
  });

  test("the next cursor is the last loaded page's", () => {
    expect(nextCursor({ entries: [], next: "a" }, [])).toBe("a");
    expect(nextCursor({ entries: [], next: "a" }, [{ entries: [], next: "b" }])).toBe("b");
    expect(nextCursor({ entries: [], next: "a" }, [{ entries: [] }])).toBeUndefined();
    expect(nextCursor(undefined, [])).toBeUndefined();
  });
});

describe("message time", () => {
  test("UTC minutes, same on server and client", () => {
    expect(messageTime("2026-01-01T12:34:56.000Z")).toBe("2026-01-01 12:34");
  });

  test("a fresh copy replaces the carried one", () => {
    const stale = entry("m3", "old");
    const fresh = entry("m3", "new");
    const merged = mergeEntries({ entries: [e0("m4")] }, [stale], [{ entries: [fresh] }]);
    expect(merged.map((x) => x.message.text)).toEqual(["m4", "new"]);
  });
});
const e0 = (id: string) => entry(id, id);
