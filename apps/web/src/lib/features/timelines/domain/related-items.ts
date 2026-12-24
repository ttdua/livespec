import type { ChangeRow } from "@livespec/changes";
import type { ChangeId } from "@livespec/contracts";
import { formatReference } from "@livespec/references";
import type { RoundView } from "@livespec/reviews";
import type { Survey } from "@livespec/scouts";
import type { UnitView } from "@livespec/units";
import { sessionLabel } from "./session-label.ts";
import type { ChangeFacts, RelatedItem, SessionFacts } from "./types.ts";

/** What a related group shows of another change of the project. */
export type ListedChange = Pick<ChangeRow, "id" | "name" | "dependsOn" | "status">;

export const issueReference = (number: number): string =>
  formatReference({ kind: "issue", id: String(number), version: 1 });

/** A new list, the newest first; of two with the same time the later one in `list` first. */
export const newestFirst = <T>(list: readonly T[], timeOf: (item: T) => Date): readonly T[] =>
  list.toReversed().toSorted((a, b) => timeOf(b).getTime() - timeOf(a).getTime());

export function changeItem(
  change: Readonly<{ id: ChangeId; name: string }>,
  listed: readonly ListedChange[],
  note: string,
): RelatedItem {
  const state = listed.find((c) => c.id === change.id)?.status.status ?? "";
  return {
    kind: "dialog",
    ref: { kind: "change", id: change.id },
    title: change.name,
    state,
    note,
  };
}

export function sessionItems(
  sessions: readonly SessionFacts[],
  units: readonly UnitView[],
  rounds: readonly RoundView[],
  surveys: readonly Survey[],
  attempts: ChangeFacts["attempts"],
): readonly RelatedItem[] {
  return newestFirst(sessions, (s) => s.createdAt).map((s) => ({
    kind: "dialog",
    ref: { kind: "session", id: s.id },
    title: sessionLabel(s, units, rounds, surveys, attempts),
    state: s.state,
    ...(s.held ? { note: "Waits for your message" } : {}),
  }));
}
