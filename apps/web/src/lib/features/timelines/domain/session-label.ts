import type { RoundView } from "@livespec/reviews";
import type { Survey } from "@livespec/scouts";
import type { UnitView } from "@livespec/units";
import { plainText } from "#lib/features/references/domain.ts";
import { firstLine } from "./row-parts.ts";
import type { ChangeFacts, SessionFacts } from "./types.ts";

type LabelUnit = Pick<UnitView, "id" | "name" | "receipts">;

function unitNames(
  session: SessionFacts,
  units: readonly LabelUnit[],
  rounds: readonly RoundView[],
  attempts: ChangeFacts["attempts"],
): string | undefined {
  const worked = new Set<string>([
    ...rounds.flatMap((r) =>
      r.reviewerSession === session.id && r.subject.kind === "unit" ? [r.subject.unitId] : [],
    ),
    ...attempts.filter((a) => a.taskId === session.taskId).map((a) => a.unitId),
  ]);
  const names = units
    .filter((u) => worked.has(u.id) || u.receipts.some((r) => r.sessionId === session.id))
    .map((u) => u.name);
  return names.length === 0 ? undefined : names.join(", ");
}

/** The session's role with the unit it worked on or the task of a scout: `implementer · api`. */
export function sessionLabel(
  session: SessionFacts,
  units: readonly LabelUnit[],
  rounds: readonly RoundView[],
  surveys: readonly Survey[],
  attempts: ChangeFacts["attempts"],
): string {
  const { role } = session;
  if (role === "main") return role;
  const about =
    role === "scout"
      ? firstLine(plainText(surveys.find((s) => s.id === session.id)?.task ?? ""))
      : unitNames(session, units, rounds, attempts);
  return about === undefined ? role : `${role} · ${about}`;
}
