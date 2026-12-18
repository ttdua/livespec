import { isRecord, type DomainError } from "@livespec/contracts";

/** An issue of a form: `path` names the field (`[]` is form-level). */
export type FormIssue = { readonly path: readonly string[]; readonly message: string };

/** Fixed copy by domain error code; codes whose copy depends on details are handled below. */
export const SETTINGS_MESSAGES: Readonly<Record<string, string>> = {
  "no-skills": "No skills found in this source.",
  "name-taken": "A skill with this name comes from another source.",
  "source-exists": "This source is already imported.",
  unreachable: "The repository could not be reached.",
  "not-found": "The source was not found.",
  "too-large": "The source is too large.",
  "invalid-source": "This source cannot be used.",
  "source-not-found": "This source no longer exists.",
  "skill-not-found": "This skill no longer exists.",
  "invalid-setting": "This setting is not valid.",
  "invalid-server": "This server definition is not valid.",
  "server-not-found": "This server no longer exists.",
  "project-not-found": "Project not found",
  "pack-not-installed": "This pack is not installed.",
  "model-not-in-pool": "This model is not in the orchestrator pool.",
  "settings-conflict": "Settings changed since they were loaded. Reload and try again.",
  unavailable: "Spec init is not available yet.",
  "already-open": "A spec-init change is already open.",
};

export const OUTSIDE_HOME_MESSAGE = "The folder must be inside your home folder.";
const FALLBACK = "Something went wrong.";

const messageOf = (code: string): string => SETTINGS_MESSAGES[code] ?? FALLBACK;

type SkillIssue = { path: string; message: string };

function skillIssues(error: DomainError<string>): readonly SkillIssue[] {
  const issues = error.details?.["issues"];
  if (!Array.isArray(issues)) return [];
  return issues.flatMap((issue: unknown) => {
    if (!isRecord(issue)) return [];
    const { path, message } = issue;
    return typeof path === "string" && typeof message === "string" ? [{ path, message }] : [];
  });
}

/**
 * Issues of a failed skill import or update. A refused folder shows on `path`; the other codes are
 * form-level, `invalid-skill` with one line per file issue.
 */
export function skillSourceIssues(error: DomainError<string>): FormIssue[] {
  if (error.code === "invalid-source") {
    return error.details?.["reason"] === "outside-roots"
      ? [{ path: ["path"], message: OUTSIDE_HOME_MESSAGE }]
      : [{ path: [], message: messageOf("invalid-source") }];
  }
  if (error.code === "invalid-skill") {
    const lines = skillIssues(error).map((i) => `${i.path}: ${i.message}`);
    return [{ path: [], message: ["A skill is not valid.", ...lines].join("\n") }];
  }
  return [{ path: [], message: messageOf(error.code) }];
}

/** Issues of a refused MCP server save: a field the library names, `name-taken` on `name`, the rest form-level. */
export function mcpServerIssues(error: DomainError<string>): FormIssue[] {
  if (error.code === "name-taken") {
    return [{ path: ["name"], message: "A server with this name already exists." }];
  }
  if (error.code === "invalid-server") {
    const field = error.details?.["field"];
    return [
      {
        path: typeof field === "string" ? field.split(".") : [],
        message: error.message,
      },
    ];
  }
  return [{ path: [], message: messageOf(error.code) }];
}
