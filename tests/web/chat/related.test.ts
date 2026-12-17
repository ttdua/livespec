import { expect, test } from "bun:test";
import { formatChip } from "@livespec/references";
import { referencedItems } from "../../../apps/web/src/lib/features/chat/domain/related.ts";
import type { ChatEntryView } from "../../../apps/web/src/lib/features/chat/domain/views.ts";

const change = { kind: "change", id: "per-ip-cap", version: 1 } as const;
const issue = { kind: "issue", id: "12", version: 1 } as const;

const entry = (
  id: string,
  text: string,
  extra: Partial<ChatEntryView["message"]> = {},
): ChatEntryView => ({
  message: {
    id,
    author: "orchestrator",
    text,
    at: "2026-12-08T00:00:00.000Z",
    widgets: [],
    ...extra,
  },
});

test("Referenced items are listed once", () => {
  const groups = referencedItems([
    entry("msg-3", `see ${formatChip("#12 Bug", issue)}`),
    entry("msg-2", `again ${formatChip("per-ip-cap", change)}`),
    entry("msg-1", `first ${formatChip("per-ip-cap", change)}`),
  ]);
  expect(groups.map((g) => [g.kind, g.items.map((i) => i.reference.id)])).toEqual([
    ["change", ["per-ip-cap"]],
    ["issue", ["12"]],
  ]);
});

test("chips, widgets and change threads count; Shaping threads do not", () => {
  const groups = referencedItems([
    entry("msg-3", "x", { thread: { kind: "shaping", id: "sh-1" } }),
    entry("msg-2", "x", { thread: { kind: "change", id: "per-ip-cap" } }),
    entry("msg-1", "x", { widgets: ["ref:request/rq-1@1"] }),
  ]);
  expect(groups.map((g) => g.kind)).toEqual(["change", "request"]);
});

test("a stored label is kept when a later mention has none", () => {
  const [group] = referencedItems([
    entry("msg-2", "x", { widgets: ["ref:change/per-ip-cap@1"] }),
    entry("msg-1", formatChip("Per IP", change)),
  ]);
  expect(group?.items[0]?.label).toBe("Per IP");
});
