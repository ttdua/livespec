import type { RoundView } from "@livespec/reviews";
import type { Survey } from "@livespec/scouts";
import type { UnitView } from "@livespec/units";
import { plainText } from "#lib/features/references/domain.ts";
import { firstLine } from "./row-parts.ts";
import { sessionsOfTask } from "./task-sessions.ts";
import type { ChangeFacts, SessionFacts } from "./types.ts";

type LabelUnit = Pick<UnitView, "id" | "name" | "receipts">;

/** What names the sessions of one change or Shaping. */
export type LabelSources = Readonly<{
  units: readonly LabelUnit[];
  rounds: readonly RoundView[];
  surveys: readonly Survey[];
  attempts: ChangeFacts["attempts"];
  /** Every session of the change; a Shaping, which has no rounds and units, needs none. */
  sessions: readonly SessionFacts[];
}>;

function unitNames(
  session: SessionFacts,
  { units, rounds, attempts, sessions }: LabelSources,
): string | undefined {
  const ids = sessionsOfTask(session, sessions);
  const worked = new Set<string>([
    ...rounds.flatMap((r) =>
      ids.has(r.reviewerSession) && r.subject.kind === "unit" ? [r.subject.unitId] : [],
    ),
    ...attempts.filter((a) => a.taskId === session.taskId).map((a) => a.unitId),
  ]);
  const names = units
    .filter((u) => worked.has(u.id) || u.receipts.some((r) => r.sessionId === session.id))
    .map((u) => u.name);
  return names.length === 0 ? undefined : names.join(", ");
}

/** The session's role with the unit it worked on or the task of a scout: `implementer · api`. */
export function sessionLabel(session: SessionFacts, sources: LabelSources): string {
  const { role, taskId } = session;
  if (role === "main") return role;
  const about =
    role === "scout"
      ? firstLine(plainText(sources.surveys.find((s) => s.taskId === taskId)?.task ?? ""))
      : unitNames(session, sources);
  return about === undefined ? role : `${role} · ${about}`;
}
