import { describe, expect, test } from "bun:test";
import { formatChip } from "@livespec/references";
import {
  composerNodes,
  nodeLength,
} from "../../../apps/web/src/lib/features/chat/domain/composer-nodes.ts";
import { mergeEntries, nextCursor } from "../../../apps/web/src/lib/features/chat/domain/pages.ts";
import { messageTime } from "../../../apps/web/src/lib/shared/domain/message-time.ts";
import {
  cardKind,
  widgetReferences,
} from "../../../apps/web/src/lib/features/chat/domain/cards.ts";
import {
  forgeItems,
  refItems,
} from "../../../apps/web/src/lib/features/chat/domain/picker-items.ts";
import {
  refreshableRefs,
  shownForgeItems,
} from "../../../apps/web/src/lib/features/chat/domain/refresh-refs.ts";
import {
  routingOfChoice,
  withRouting,
} from "../../../apps/web/src/lib/features/chat/domain/redirect.ts";
import { draftAction } from "../../../apps/web/src/lib/features/chat/domain/composer.ts";
import {
  openChangeHits,
  openShapings,
  redirectEmptyText,
  redirectReason,
  redirectSearchText,
  shapingChoices,
} from "../../../apps/web/src/lib/features/chat/domain/redirect.ts";
import { redirectStatus } from "../../../apps/web/src/lib/features/chat/server/chat-status.ts";
import {
  redirectTargetOf,
  threadOf,
} from "../../../apps/web/src/lib/features/chat/server/chat-input.ts";
import {
  followsArrival,
  restoreTarget,
  showNewMessages,
} from "../../../apps/web/src/lib/features/chat/domain/scroll.ts";
import type { RelatedView } from "../../../apps/web/src/lib/features/chat/domain/views.ts";
import { atBottom, BOTTOM_SLACK } from "../../../apps/web/src/lib/shared/domain/scroll-end.ts";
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

describe("shown forge items", () => {
  test("each issue and pull request of texts and widgets once; a non-number is skipped", () => {
    const cap = formatChip("cap", { kind: "requirement", id: "q1", version: 1 });
    const issue = formatChip("#12 x", { kind: "issue", id: "12", version: 1 });
    const legacy = formatChip("Old", { kind: "issue", id: "legacy", version: 1 });
    const withWidgets = entry("m2", issue);
    const items = shownForgeItems([
      {
        ...withWidgets,
        message: {
          ...withWidgets.message,
          widgets: ["ref:pull-request/30@1", "ref:issue/12@3"],
        },
      },
      entry("m1", `${cap} ${issue} ${legacy}`),
    ]);
    expect(items).toEqual([
      { kind: "issue", number: 12 },
      { kind: "pull-request", number: 30 },
    ]);
  });
});

describe("picker rows", () => {
  test("Issue found with its prefix", () => {
    const [row] = refItems([
      {
        kind: "issue",
        title: "Rate limit bug",
        path: "#12",
        state: "open",
        reference: "ref:issue/12@4",
      },
    ]);
    expect(row).toMatchObject({ detail: "#12", chipLabel: "#12 Rate limit bug" });
    expect(row?.reference).toEqual({ kind: "issue", id: "12", version: 1 });
  });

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
});

describe("paging copies", () => {
  test("a fresh copy replaces the carried one", () => {
    const merged = mergeEntries(
      { entries: [entry("m4", "m4")] },
      [entry("m3", "old")],
      [{ entries: [entry("m3", "new")] }],
    );
    expect(merged.map((x) => x.message.text)).toEqual(["m4", "new"]);
  });
});

describe("widget references", () => {
  test("keep the stored version", () => {
    expect(widgetReferences(["ref:change/c1@3", "nope"])).toEqual([
      { kind: "change", id: "c1", version: 3 },
    ]);
  });
});

describe("scroll decisions", () => {
  test("restore: the anchor when present, else the bottom", () => {
    expect(restoreTarget("m2", (id) => id === "m2")).toEqual({ kind: "anchor", id: "m2" });
    expect(restoreTarget("m2", () => false)).toEqual({ kind: "bottom" });
    expect(restoreTarget(undefined, () => true)).toEqual({ kind: "bottom" });
  });
  describe("follow a newer message only when the previous newest still ends in view", () => {
    const viewport = { bottom: 600 };
    const anchor = (below: number) => ({ bottom: 600 + below });
    test("anchor at the viewport bottom follows; the new row below does not count", () => {
      expect(followsArrival(anchor(0), viewport, "m2", "m1")).toBe(true);
    });
    test("anchor far below the viewport (scrolled up) does not follow", () => {
      expect(followsArrival(anchor(1500), viewport, "m2", "m1")).toBe(false);
    });
    test("slack edge", () => {
      expect(followsArrival(anchor(BOTTOM_SLACK), viewport, "m2", "m1")).toBe(true);
      expect(followsArrival(anchor(BOTTOM_SLACK + 1), viewport, "m2", "m1")).toBe(false);
      expect(followsArrival(anchor(-200), viewport, "m2", "m1")).toBe(true);
    });
    test("a missing anchor row with a known followed message never follows", () => {
      expect(followsArrival(undefined, viewport, "m2", "m1")).toBe(false);
    });
    test("nothing shown before (empty chat) follows the first message", () => {
      expect(followsArrival(undefined, viewport, "m1", undefined)).toBe(true);
    });
    test("no newer message does not follow", () => {
      expect(followsArrival(anchor(0), viewport, "m2", "m2")).toBe(false);
      expect(followsArrival(anchor(0), viewport, undefined, "m1")).toBe(false);
    });
  });
});

describe("draft after an edit", () => {
  test("empty edit clears a stored draft, keeps a prefill-only one unsaved", () => {
    expect(draftAction({ text: "", key: "k" }, true)).toBe("clear");
    expect(draftAction({ text: "", key: "k" }, false)).toBe("none");
    expect(draftAction({ text: "x ", key: "k", prefill: "x " }, false)).toBe("none");
    expect(draftAction({ text: "x ", key: "k", prefill: "x " }, true)).toBe("clear");
    expect(draftAction({ text: "hi", key: "k" }, true)).toBe("save");
  });
});

describe("redirect helpers", () => {
  const related: RelatedView = {
    waiting: [],
    running: [],
    changes: {
      c1: { name: "a", state: "phase x", statusLine: "", waiting: 0, closed: false },
      c2: { name: "b", state: "merged", statusLine: "", waiting: 0, closed: true },
    },
    shapings: {
      s1: { title: "Open", status: "active", open: true },
      s2: { title: "Done", status: "closed", open: false },
    },
  };
  const hit = (id: string, kind = "change") => ({ kind, id, title: id });
  test("openChangeHits keeps open changes only", () => {
    const hits = [hit("c1"), hit("c2"), hit("zz"), hit("c1", "request")];
    expect(openChangeHits(hits, related).map((h) => h.id)).toEqual(["c1"]);
    expect(openChangeHits(hits, undefined)).toEqual([]);
  });
  test("openShapings keeps open ones", () => {
    expect(openShapings(related)).toEqual([{ id: "s1", title: "Open", status: "active" }]);
    expect(openShapings(undefined)).toEqual([]);
  });
  test("redirectSearchText searches changes always and Shapings only for a text", () => {
    expect(redirectSearchText("change", "")).toBe("chg:");
    expect(redirectSearchText("change", "cap")).toBe("chg:cap");
    expect(redirectSearchText("add-shaping", " rate ")).toBe("sh:rate");
    expect(redirectSearchText("add-shaping", "")).toBeUndefined();
    expect(redirectSearchText("add-shaping", "  ")).toBeUndefined();
    expect(redirectSearchText("new-shaping", "x")).toBeUndefined();
    expect(redirectSearchText(undefined, "x")).toBeUndefined();
  });
  const twoOpen: RelatedView = {
    ...related,
    shapings: { ...related.shapings, s3: { title: "Other", status: "active", open: true } },
  };
  const open = { id: "s1", title: "Open", status: "active" };
  const other = { id: "s3", title: "Other", status: "active" };
  const found = [
    hit("s3", "shaping"),
    hit("s2", "shaping"),
    hit("s1", "shaping"),
    hit("zz", "shaping"),
    hit("s1"),
  ];
  test("shapingChoices lists every open Shaping for a blank text", () => {
    expect(shapingChoices("", [], twoOpen)).toEqual([open, other]);
    expect(shapingChoices("  ", found, twoOpen)).toEqual([open, other]);
  });
  test("shapingChoices keeps the open Shapings among the hits, in search order", () => {
    expect(shapingChoices("o", found, twoOpen)).toEqual([other, open]);
  });
  test("shapingChoices lists nothing before the related read", () => {
    expect(shapingChoices("", found, undefined)).toEqual([]);
    expect(shapingChoices("o", found, undefined)).toEqual([]);
  });
  test("redirectEmptyText tells a running and a failed search from an empty answer", () => {
    expect(redirectEmptyText("change", "running")).toBe("Searching…");
    expect(redirectEmptyText("add-shaping", "running")).toBe("Searching…");
    expect(redirectEmptyText("change", "failed")).toBe("Search unavailable");
    expect(redirectEmptyText("add-shaping", "failed")).toBe("Search unavailable");
    expect(redirectEmptyText("change", "settled")).toBe("No open change");
    expect(redirectEmptyText("add-shaping", "settled")).toBe("No open Shaping");
  });
  test("redirectReason and redirectStatus", () => {
    expect(redirectReason("change-closed")).toBe("change closed");
    expect(redirectStatus("shaping-not-found")).toBe(404);
    expect(redirectStatus("change-closed")).toBe(409);
  });
  test("redirect targets", () => {
    const ok = redirectTargetOf({ decision: "attach", changeId: "chg_1" });
    expect(ok.ok).toBe(true);
    expect(redirectTargetOf({ decision: "attach", changeId: "bad id" }).ok).toBe(false);
    expect(redirectTargetOf({ decision: "reply" })).toEqual({
      ok: true,
      value: { decision: "reply" },
    });
    expect(redirectTargetOf({ decision: "shape", title: "T" })).toEqual({
      ok: true,
      value: { decision: "shape", title: "T" },
    });
  });
  test("thread field", () => {
    expect(threadOf(undefined)).toBeUndefined();
    expect(threadOf("shaping:s1")).toEqual({ kind: "shaping", id: "s1" });
    expect(threadOf("change:c1")).toEqual({ kind: "change", id: "c1" });
  });
});
