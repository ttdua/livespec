import type { RoundView } from "@livespec/reviews";
import type { Survey } from "@livespec/scouts";
import type { UnitView } from "@livespec/units";
import type { SessionFacts } from "./types.ts";

type LabelUnit = Pick<UnitView, "id" | "name" | "receipts">;

function unitNames(
  session: SessionFacts,
  units: readonly LabelUnit[],
  rounds: readonly RoundView[],
): string | undefined {
  const reviewed = new Set<string>(
    rounds.flatMap((r) =>
      r.reviewerSession === session.id && r.subject.kind === "unit" ? [r.subject.unitId] : [],
    ),
  );
  const names = units
    .filter((u) => reviewed.has(u.id) || u.receipts.some((r) => r.sessionId === session.id))
    .map((u) => u.name);
  return names.length === 0 ? undefined : names.join(", ");
}

const firstLine = (text: string): string | undefined =>
  text
    .split("\n")
    .map((line) => line.trim())
    .find((line) => line !== "");

/** The session's role with the unit it worked on or the task of a scout: `implementer · api`. */
export function sessionLabel(
  session: SessionFacts,
  units: readonly LabelUnit[],
  rounds: readonly RoundView[],
  surveys: readonly Survey[],
): string {
  const { role } = session;
  if (role === "main") return role;
  const about =
    role === "scout"
      ? firstLine(surveys.find((s) => s.id === session.id)?.task ?? "")
      : unitNames(session, units, rounds);
  return about === undefined ? role : `${role} · ${about}`;
}
