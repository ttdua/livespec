import { isRecord, type DomainError } from "@livespec/contracts";
import { error, invalid } from "@sveltejs/kit";

const SETTINGS_CONFLICT_MESSAGE = "Settings changed since they were loaded. Reload and try again.";
const MODEL_NOT_IN_POOL_MESSAGE = "This model is not in the orchestrator pool.";
const DEFAULT_STATUS = 500;

type FieldIssue = { readonly path: string; readonly message: string };

function fieldIssues(domain: DomainError<string>): FieldIssue[] {
  const issues = domain.details?.["issues"];
  if (!Array.isArray(issues)) return [];
  return issues.flatMap((issue: unknown) => {
    if (!isRecord(issue)) return [];
    const { path, message } = issue;
    return typeof path === "string" && typeof message === "string" ? [{ path, message }] : [];
  });
}

function formMessageOf(domain: DomainError<string>): string {
  if (domain.code === "settings-conflict") return SETTINGS_CONFLICT_MESSAGE;
  if (domain.code === "model-not-in-pool") return MODEL_NOT_IN_POOL_MESSAGE;
  return domain.message;
}

/** Refuses a form submission with the domain error's issues, keeping each field path (`rates.input` → `["rates","input"]`). */
export function invalidFromDomain(domain: DomainError<string>): never {
  const issues = fieldIssues(domain);
  if (issues.length > 0) {
    invalid(...issues.map(({ path, message }) => ({ message, path: path.split(".") })));
  }
  invalid(formMessageOf(domain));
}

/** Throws an HTTP error for a domain error: the status mapped for its code, else 500. */
export function errorFromDomain(
  domain: DomainError<string>,
  statusByCode: Readonly<Record<string, number>> = {},
): never {
  error(statusByCode[domain.code] ?? DEFAULT_STATUS, domain.message);
}
