import type { Async, SessionId } from "@livespec/contracts";
import type { PortIssue } from "./shaping-ports.ts";

export type ScoutFindingEvidenceArg =
  | { kind: "file"; path: string; line: number }
  | { kind: "command"; command: string; output: string }
  | { kind: "link"; url: string };

/** One finding as the scout writes it; the surveys port checks the rules per item. */
export type ScoutFindingArg = {
  text: string;
  files: readonly { path: string; line?: number }[];
  evidence: readonly ScoutFindingEvidenceArg[];
};

export type ScoutSurveyStateName = "open" | "submitted" | "abandoned";

/** The survey of a scout's task, whatever the subject of its binding. */
export type ScoutSurveys = {
  stateOf(taskId: string): Promise<ScoutSurveyStateName | undefined>;
  record(
    taskId: string,
    items: readonly ScoutFindingArg[],
  ): Async<
    {
      recorded: readonly number[];
      rejected: readonly { index: number; issues: readonly PortIssue[] }[];
    },
    string
  >;
  submit(
    taskId: string,
    result: { summary: string; openPoints: readonly string[] },
  ): Async<{ surveyId: SessionId; findings: number }, string>;
};

export type ScoutAgentPorts = { surveys: ScoutSurveys };

/** Evidence caps of the scout tools; `tests/repo/scout-caps-parity.test.ts` pins them to the scouts domain. */
export const SCOUT_EVIDENCE_CAPS = { path: 500, command: 2000, output: 2000, url: 500 } as const;
