import { idOf } from "@livespec/contracts";
import { newSurvey, type OpenSurvey, type Survey } from "../../src/domain/survey.ts";

export const PROJECT = idOf("project", "prj-1");
export const SHAPING = idOf("shaping", "sh-1");
export const DISPATCHER = idOf("session", "s-1");
export const SCOUT = idOf("session", "s-9");
export const TASK = "shaping:sh-1:scout:s-9";
export const OPENED_AT = new Date("2026-12-25T10:00:00Z");

export const openRequest = (patch: Partial<OpenSurvey> = {}): OpenSurvey => ({
  id: SCOUT,
  taskId: TASK,
  projectId: PROJECT,
  subject: { kind: "shaping", shapingId: SHAPING },
  dispatcher: DISPATCHER,
  task: "find the callers of rateLimit",
  ...patch,
});

export const surveyOf = (patch: Partial<OpenSurvey> = {}): Survey =>
  newSurvey(openRequest(patch), OPENED_AT);

/** A valid scout finding item. */
export const findingItem = (patch: Record<string, unknown> = {}) => ({
  text: "rateLimit has three callers",
  files: [{ path: "src/limit.ts", line: 3 }],
  evidence: [{ kind: "file", path: "src/limit.ts", line: 3 }],
  ...patch,
});
