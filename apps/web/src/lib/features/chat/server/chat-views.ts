import type { ChangeRow } from "@livespec/changes";
import type { ChatEntry, ChatMessage } from "@livespec/orchestrator";
import { formatReference } from "@livespec/references";
import type { RequestRow } from "@livespec/requests";
import type { ShapingRow } from "@livespec/shapings";
import type { RoutingRecord } from "@livespec/inputs";
import { statusLine } from "#lib/shared/domain/status-line.ts";
import { statusText } from "#lib/shared/domain/status-text.ts";
import type {
  ChangeRelated,
  ChatEntryView,
  ChatMessageView,
  RelatedView,
  RoutingView,
} from "../domain/views.ts";

export const messageView = (m: ChatMessage): ChatMessageView => ({
  id: m.id,
  author: m.author,
  text: m.text,
  at: m.at.toISOString(),
  widgets: m.widgets.map(formatReference),
  ...(m.thread === undefined ? {} : { thread: { kind: m.thread.kind, id: m.thread.id } }),
  ...(m.replyTo === undefined ? {} : { replyTo: m.replyTo }),
});

export const routingOf = (
  r: { readonly decision: RoutingView["decision"]; readonly changeId?: string | undefined },
  at: Date,
): RoutingView => ({
  decision: r.decision,
  ...(r.changeId === undefined ? {} : { changeId: r.changeId }),
  at: at.toISOString(),
});

/** The routing in force, and the earlier ones oldest first. */
export function routingViews(record: RoutingRecord): NonNullable<ChatEntryView["routing"]> {
  const all = [
    routingOf(record.routing, record.at),
    ...record.redirects.map((r) => routingOf(r, r.at)),
  ];
  const current = all.at(-1) ?? routingOf(record.current, record.at);
  return { current, history: all.slice(0, -1) };
}

export const entryView = (e: ChatEntry): ChatEntryView => ({
  message: messageView(e.message),
  ...(e.routing === undefined ? {} : { routing: routingViews(e.routing) }),
  ...(e.waiting === undefined ? {} : { waiting: e.waiting }),
  ...(e.question === undefined ? {} : { question: e.question }),
});

function changeState(row: ChangeRow): string {
  const { state } = row;
  if (state.stage === "not-started") return "not started";
  if (state.stage === "started") return state.paused ? "paused" : `phase ${state.phase.phaseId}`;
  return state.outcome.kind === "merged" ? "merged" : "abandoned";
}

function waitingByChange(waiting: readonly RequestRow[]): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();
  for (const row of waiting) {
    if (row.subject.kind !== "change") continue;
    counts.set(row.subject.changeId, (counts.get(row.subject.changeId) ?? 0) + 1);
  }
  return counts;
}

const relatedChange = (row: ChangeRow, waiting: number): ChangeRelated => {
  const closed = row.state.stage === "closed";
  return {
    name: row.name,
    state: changeState(row),
    statusLine: closed
      ? ""
      : statusText({ status: row.status.status, reasons: statusLine(row.status.reasons) }),
    waiting,
    closed,
  };
};

const shapingOpen = (row: ShapingRow): boolean =>
  row.state.stage === "queued" || row.state.stage === "active";

export function relatedView(
  waiting: readonly RequestRow[],
  changes: readonly ChangeRow[],
  shapings: readonly ShapingRow[],
): RelatedView {
  const counts = waitingByChange(waiting);
  const changeMap: Record<string, ChangeRelated> = {};
  const running: Array<RelatedView["running"][number]> = [];
  for (const row of changes) {
    const view = relatedChange(row, counts.get(row.id) ?? 0);
    changeMap[row.id] = view;
    if (row.state.stage === "started") {
      running.push({ kind: "change", id: row.id, title: row.name, status: view.statusLine });
    }
  }
  const shapingMap: Record<string, RelatedView["shapings"][string]> = {};
  for (const row of shapings) {
    shapingMap[row.id] = { title: row.title, status: row.status, open: shapingOpen(row) };
    if (shapingOpen(row)) {
      running.push({ kind: "shaping", id: row.id, title: row.title, status: row.status });
    }
  }
  return {
    waiting: waiting.map((r) => ({ id: r.id, ask: r.ask, whyNow: r.whyNow, kind: r.kind })),
    running,
    changes: changeMap,
    shapings: shapingMap,
  };
}
