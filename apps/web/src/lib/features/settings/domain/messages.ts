import { isRecord, type DomainError } from "@livespec/contracts";
import type { EntryError } from "@livespec/decider-system-one";
import {
  COMMAND_MESSAGE,
  SCORE_MESSAGE,
  SCORED_TAGS,
  WHOLE_NUMBER_MESSAGE,
} from "./worker-pool.ts";

/**
 * An issue of a form: `path` names the field (`[]` is form-level). `gone` marks a refusal because
 * the edited entry no longer exists.
 */
export type FormIssue = {
  readonly path: readonly string[];
  readonly message: string;
  readonly gone?: true;
};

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

/** An issue of a domain error; `path` is dotted. */
export type SettingsIssue = { readonly path: string; readonly message: string };

/** The issues a domain error carries in its details; none when it has no such list. */
export function detailIssues(error: DomainError<string>): readonly SettingsIssue[] {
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
    const lines = detailIssues(error).map((i) => `${i.path}: ${i.message}`);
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

const asList = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((x): x is string => typeof x === "string") : [];

const projectNames = (details: DomainError<string>["details"]): string[] => {
  const projects = details?.["projects"];
  if (!Array.isArray(projects)) return [];
  return projects.flatMap((p: unknown) =>
    isRecord(p) && typeof p["name"] === "string" ? [p["name"]] : [],
  );
};

const at = (path: string, message: string): FormIssue[] => [{ path: [path], message }];

const formLevel = (message: string): FormIssue[] => [{ path: [], message }];

const gone = (issues: FormIssue[]): FormIssue[] =>
  issues.map((issue) => ({ ...issue, gone: true }));

/** Issues of a refused orchestrator provider or pool command (design D9); never carries a key. */
export function providerIssues(
  error: DomainError<string>,
  keyField: "id" | "providerId" = "id",
): FormIssue[] {
  switch (error.code) {
    case "invalid-provider": {
      const issues = detailIssues(error);
      if (issues.length === 0) return [{ path: [], message: "This provider is not valid." }];
      return issues.map((i) => ({
        path: i.path === "" ? [] : i.path.split("."),
        message: i.message,
      }));
    }
    case "provider-exists":
      return at("id", "A provider with this id already exists.");
    case "provider-not-found":
      return gone(at(keyField, "This provider no longer exists."));
    case "provider-in-use": {
      const models = asList(error.details?.["models"]);
      return at("id", `Pool models still use this provider: ${models.join(", ")}.`);
    }
    case "unknown-provider":
      return at("modelId", "This model's provider is not registered.");
    case "unknown-model":
      return at("modelId", "This provider does not serve this model.");
    case "model-exists":
      return at("modelId", "This model is already in the pool.");
    case "model-in-use": {
      const names = projectNames(error.details);
      return at("modelId", `Projects still use this model: ${names.join(", ")}.`);
    }
    case "no-credential":
      return [{ path: [], message: "Set a key for this provider first." }];
    case "discovery-failed":
      return [{ path: [], message: "The provider's models could not be listed." }];
    default:
      return [{ path: [], message: messageOf(error.code) }];
  }
}

/** The fixed copy of a pool field; other fields keep the domain's text. */
const POOL_FIELD_MESSAGES: Readonly<Record<string, string>> = {
  command: COMMAND_MESSAGE,
  sessionLimit: WHOLE_NUMBER_MESSAGE,
};

function poolFieldIssue({ path, message }: SettingsIssue): FormIssue {
  const [field = "", key] = path.split(".");
  const index = SCORED_TAGS.findIndex((tag) => tag === key);
  if (field === "scores" && index >= 0) {
    return { path: ["scores", String(index), "value"], message: SCORE_MESSAGE };
  }
  return { path: path.split("."), message: POOL_FIELD_MESSAGES[path] ?? message };
}

/**
 * Issues of a refused runtime command. `added` names the runtime being added and the field that
 * chose it (`runtime` for a known one, `id` for a custom one), where a taken id is refused.
 */
export function runtimeIssues(
  error: DomainError<string>,
  added?: { readonly field: "runtime" | "id"; readonly id: string },
): FormIssue[] {
  if (error.code === "invalid-agent") return detailIssues(error).map(poolFieldIssue);
  if (error.code === "agent-exists" && added !== undefined) {
    return at(added.field, `${added.id} is already added.`);
  }
  if (error.code === "agent-not-found") return gone(formLevel("This runtime no longer exists."));
  return formLevel(messageOf(error.code));
}

/** Issues of a refused worker model edit; a score shows on its indexed field. */
export function modelIssues(error: DomainError<string>): FormIssue[] {
  if (error.code === "invalid-model") return detailIssues(error).map(poolFieldIssue);
  if (error.code === "model-not-found") return gone(formLevel("This model no longer exists."));
  return formLevel(messageOf(error.code));
}

/** Issues of a refused decider command. */
export function deciderIssues(error: EntryError): FormIssue[] {
  if (error.code === "invalid-entry") {
    return error.issues.map(({ field, message }) => ({ path: [field], message }));
  }
  if (error.code === "entry-exists") return at("id", "An entry with this id already exists.");
  return gone(formLevel("This decider no longer exists."));
}
