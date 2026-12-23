import {
  EFFORTS,
  TIMELINE_INPUT_MAX_CHARS,
  TIMELINE_MAX_EVENTS,
  TIMELINE_REPORT_MAX_CHARS,
  isOneOf,
  type Effort,
  type TimelineEvent,
  type TimelineEvents,
} from "@livespec/contracts";
import { recordOrNull } from "./record-or-null.ts";
import type { DecisionRecord } from "./records.ts";

/** The effort the creation decision chose: its effort data, else its answer. */
function creationLevel(session: DecisionRecord): Effort | undefined {
  if (session.effort !== undefined) return session.effort.level;
  const level = recordOrNull(session.answer)?.["effort"];
  return isOneOf(EFFORTS, level) ? level : undefined;
}

function creationEvent(session: DecisionRecord): TimelineEvent | undefined {
  const level = creationLevel(session);
  if (level === undefined) return undefined;
  const tier = session.tier?.used ?? session.tier?.requested;
  return {
    at: session.occurredAt,
    type: "decided",
    creation: true,
    ...(tier === undefined ? {} : { tier }),
    level,
  };
}

/** The `decided` events of a session's own records, in the order given. */
export function decidedEvents(
  session: DecisionRecord | undefined,
  efforts: readonly DecisionRecord[],
): readonly TimelineEvent[] {
  const created = session === undefined ? undefined : creationEvent(session);
  const later = efforts.flatMap((r): TimelineEvent[] =>
    r.effort === undefined
      ? []
      : [
          {
            at: r.occurredAt,
            type: "decided",
            creation: false,
            level: r.effort.level,
            triggerKinds: (r.triggers ?? []).map((t) => t.kind),
          },
        ],
  );
  return created === undefined ? later : [created, ...later];
}

/** The event with its Input or turn text within the bound; the same object when nothing is cut. */
function cutText(e: TimelineEvent): TimelineEvent {
  if (e.type !== "input" && e.type !== "turn") return e;
  const max = e.type === "input" ? TIMELINE_INPUT_MAX_CHARS : TIMELINE_REPORT_MAX_CHARS;
  return e.text === undefined || e.text.length <= max ? e : { ...e, text: e.text.slice(0, max) };
}

/**
 * Orders decisions and caller events by instant (a decision first on a tie), keeps the creation
 * decision first and the latest others within the bound, and cuts Input and turn texts.
 */
export function mergeTimeline(
  decided: readonly TimelineEvent[],
  caller: TimelineEvents | undefined,
  decidedTruncated: boolean,
): TimelineEvents {
  const first = decided[0];
  const created = first?.type === "decided" && first.creation ? first : undefined;
  const all = [...(created === undefined ? decided : decided.slice(1)), ...(caller?.events ?? [])];
  const current = all.filter((e) => created === undefined || e.at >= created.at);
  const others = current
    .map((e, order) => ({ e, order, rank: e.type === "decided" ? 0 : 1 }))
    .toSorted((a, b) => a.e.at.getTime() - b.e.at.getTime() || a.rank - b.rank || a.order - b.order)
    .map(({ e }) => e);
  const room = created === undefined ? TIMELINE_MAX_EVENTS : TIMELINE_MAX_EVENTS - 1;
  const kept = others.slice(-room);
  const textCut = kept.some((e) => cutText(e) !== e);
  return {
    events: [...(created === undefined ? [] : [created]), ...kept].map(cutText),
    truncated:
      decidedTruncated ||
      (caller?.truncated ?? false) ||
      current.length < all.length ||
      kept.length < others.length ||
      textCut,
  };
}
