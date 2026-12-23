import { idOf } from "@livespec/contracts";
import type { Finding } from "../../src/domain/finding.ts";
import type { Round } from "../../src/domain/round.ts";

export const CHANGE = idOf("change", "chg-1");
export const PROJECT = idOf("project", "prj-1");
export const SESSION = idOf("session", "ses-1");

export const roundOf = (id: string, patch: Partial<Round> = {}): Round => ({
  id: idOf("review", id),
  projectId: PROJECT,
  changeId: CHANGE,
  phaseId: "review",
  phaseKind: "review",
  iteration: 1,
  subject: { kind: "change" },
  number: 1,
  reviewerSession: SESSION,
  advisory: false,
  headSha: "abc123",
  state: "open",
  openedAt: new Date(1_000),
  ...patch,
});

export const findingOf = (id: string, round: Round, patch: Partial<Finding> = {}): Finding => ({
  id: idOf("finding", id),
  roundId: round.id,
  changeId: round.changeId,
  severity: "major",
  category: "defect",
  title: `Finding ${id}`,
  location: { kind: "file", path: "src/a.ts", line: 3 },
  evidence: "it breaks",
  fix: "fix it",
  route: { kind: "fix-here" },
  itemVersion: 1,
  verdicts: [],
  rebuttals: [],
  decisions: [],
  ...patch,
});
