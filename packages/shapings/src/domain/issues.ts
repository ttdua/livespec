import {
  PRIORITIES,
  domainError,
  err,
  isOneOf,
  ok,
  type Priority,
  type Result,
} from "@livespec/contracts";
import type { InvalidBrief, InvalidShaping, ShapingIssue } from "./shaping.ts";

/** Shared pieces of the validators: issue lists with dotted paths. */
export const CONTROL = /\p{Cc}/u;

/** Reports a priority that is not one of `PRIORITIES` and returns `normal` in its place. */
export function priorityOf(raw: unknown, path: string, issues: ShapingIssue[]): Priority {
  if (isOneOf(PRIORITIES, raw)) return raw;
  issues.push({ path, message: `must be one of ${PRIORITIES.join(", ")}` });
  return "normal";
}

const summary = (issues: readonly ShapingIssue[]): string =>
  issues.map((i) => `${i.path}: ${i.message}`).join("; ");

export function invalidShaping(issues: readonly ShapingIssue[]): InvalidShaping {
  return {
    ...domainError("invalid-shaping", `invalid shaping: ${summary(issues)}`),
    details: { issues },
  };
}

export function invalidBrief(issues: readonly ShapingIssue[]): InvalidBrief {
  return {
    ...domainError("invalid-brief", `invalid brief: ${summary(issues)}`),
    details: { issues },
  };
}

export const joinPath = (base: string, key: string | number): string =>
  base === "" ? String(key) : `${base}.${key}`;

export const isBlank = (raw: unknown): boolean => typeof raw !== "string" || raw.trim() === "";

/** A non-blank string field; reports and returns "" when it is not one. */
export function text(raw: unknown, path: string, issues: ShapingIssue[]): string {
  if (typeof raw === "string" && raw.trim() !== "") return raw;
  issues.push({ path, message: "must be a non-empty string" });
  return "";
}

export function strings(raw: unknown, path: string, issues: ShapingIssue[]): readonly string[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) {
    issues.push({ path, message: "must be a list of strings" });
    return [];
  }
  const out: string[] = [];
  raw.forEach((v, i) => {
    if (typeof v === "string" && v.trim() !== "") out.push(v);
    else issues.push({ path: joinPath(path, i), message: "must be a non-empty string" });
  });
  return out;
}

export function issueNumber(raw: unknown, path: string, issues: ShapingIssue[]): number {
  if (typeof raw === "number" && Number.isInteger(raw) && raw >= 1) return raw;
  issues.push({ path, message: "must be a positive integer" });
  return 0;
}

export function unknownFields(
  raw: Readonly<Record<string, unknown>>,
  known: readonly string[],
  base: string,
  issues: ShapingIssue[],
): void {
  for (const k of Object.keys(raw)) {
    if (!known.includes(k)) issues.push({ path: joinPath(base, k), message: "unknown field" });
  }
}

export function finish<T, E>(
  issues: readonly ShapingIssue[],
  value: T,
  fail: (i: readonly ShapingIssue[]) => E,
): Result<T, E> {
  return issues.length > 0 ? err(fail(issues)) : ok(value);
}
