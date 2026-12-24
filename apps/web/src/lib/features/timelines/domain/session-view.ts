import type { ActivityKind } from "@livespec/session-pool";
import { formatSince } from "#lib/shared/domain/since.ts";
import type { SessionBody } from "./types.ts";

export type SessionField = Readonly<{ label: string; value: string }>;

type ShownSession = Pick<
  SessionBody,
  "role" | "state" | "agent" | "model" | "effort" | "startedAt" | "endedAt"
>;

const NOT_RECORDED = "None";

function runTime(startedAt: string, end: number): string {
  const since = formatSince(startedAt, end);
  return since === "just now" ? "under 1m" : since;
}

/** The facts of a session in display order; a running one lasts until `now` (ms). */
export function sessionFields(session: ShownSession, now: number): readonly SessionField[] {
  const { role, state, agent, model, effort, startedAt, endedAt } = session;
  return [
    { label: "Role", value: role },
    { label: "State", value: state },
    { label: "Agent", value: agent ?? NOT_RECORDED },
    { label: "Model", value: model ?? NOT_RECORDED },
    { label: "Effort", value: effort ?? NOT_RECORDED },
    {
      label: "Run time",
      value: runTime(startedAt, endedAt === undefined ? now : Date.parse(endedAt)),
    },
  ];
}

const ACTIVITY_LABELS: Readonly<Record<ActivityKind, string | undefined>> = {
  message: undefined,
  "tool-call": "Tool call",
  warning: "Warning",
  permission: "Permission",
  effort: "Effort",
};

/** What a row of the activity is, in words; `undefined` for the agent's own messages. */
export const activityLabel = (kind: ActivityKind): string | undefined => ACTIVITY_LABELS[kind];

/** The changed lines of one file: `+3 -1`. */
export const lineCounts = ({ added, removed }: Readonly<{ added: number; removed: number }>) =>
  `+${added} -${removed}`;
