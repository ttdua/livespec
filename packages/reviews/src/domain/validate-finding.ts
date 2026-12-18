import type { ItemRefusal } from "./errors.ts";
import type { FindingCategory, FindingLocation, NewFinding, Severity } from "./finding.ts";

import { isRecord, text } from "./raw.ts";
import { MAX_TEXT, MAX_TITLE, tooLong, unsafePath, type Issue } from "./limits.ts";

type Parsed<T> = { value?: T; issues: Issue[] };

const isSeverity = (v: unknown): v is Severity =>
  v === "critical" || v === "major" || v === "minor" || v === "nit";

const isCategory = (v: unknown): v is FindingCategory =>
  v === "defect" || v === "decision" || v === "out-of-scope" || v === "lowered-standards";

const issueAt = (path: string, message: string): Issue[] => [{ path, message }];

function pathProblem(path: string): string | undefined {
  const unsafe = unsafePath(path);
  if (unsafe !== undefined) return unsafe;
  if (path.startsWith("/")) return "path must be relative";
  if (path.split("/").includes("..")) return "path must not contain ..";
  return undefined;
}

function lineOf(raw: unknown): Parsed<number | undefined> {
  if (raw === undefined) return { value: undefined, issues: [] };
  if (typeof raw === "number" && Number.isInteger(raw) && raw >= 1) {
    return { value: raw, issues: [] };
  }
  return { issues: issueAt("location.line", "line must be a positive integer") };
}

function fileLocation(raw: Record<string, unknown>): Parsed<FindingLocation> {
  const given = text(raw["path"]);
  if (given === undefined) return { issues: issueAt("location.path", "path must not be empty") };
  const path = given.startsWith("./") ? given.slice(2) : given;
  const problem = pathProblem(path);
  if (problem !== undefined) return { issues: issueAt("location.path", problem) };
  const line = lineOf(raw["line"]);
  if (line.issues.length > 0) return { issues: line.issues };
  const withLine = line.value === undefined ? {} : { line: line.value };
  return { value: { kind: "file", path, ...withLine }, issues: [] };
}

function referenceLocation(raw: Record<string, unknown>): Parsed<FindingLocation> {
  const ref = text(raw["ref"]);
  if (ref === undefined) return { issues: issueAt("location.ref", "ref must not be empty") };
  return { value: { kind: "reference", ref }, issues: [] };
}

function locationOf(raw: unknown): Parsed<FindingLocation> {
  if (!isRecord(raw)) return { issues: issueAt("location", "location is required") };
  if (raw["kind"] === "file") return fileLocation(raw);
  if (raw["kind"] === "reference") return referenceLocation(raw);
  return { issues: issueAt("location.kind", "kind must be file or reference") };
}

function required<T>(value: T | undefined, field: string, message: string): Parsed<T> {
  return value === undefined ? { issues: issueAt(field, message) } : { value, issues: [] };
}

function parseOne(item: unknown): Parsed<NewFinding> {
  if (!isRecord(item)) return { issues: issueAt("", "finding must be an object") };
  const severity = required(
    isSeverity(item["severity"]) ? item["severity"] : undefined,
    "severity",
    "severity must be critical, major, minor or nit",
  );
  const category = required(
    isCategory(item["category"]) ? item["category"] : undefined,
    "category",
    "category must be defect, decision, out-of-scope or lowered-standards",
  );
  const title = required(text(item["title"]), "title", "title must not be empty");
  const location = locationOf(item["location"]);
  const evidence = required(text(item["evidence"]), "evidence", "evidence must not be empty");
  const fix = required(text(item["fix"]), "fix", "fix must not be empty");
  const issues = [
    ...[severity, category, title, location, evidence, fix].flatMap((p) => p.issues),
    ...tooLong("title", title.value, MAX_TITLE),
    ...tooLong("evidence", evidence.value, MAX_TEXT),
    ...tooLong("fix", fix.value, MAX_TEXT),
  ];
  if (issues.length > 0) return { issues };
  if (
    severity.value === undefined ||
    category.value === undefined ||
    title.value === undefined ||
    location.value === undefined ||
    evidence.value === undefined ||
    fix.value === undefined
  ) {
    return { issues };
  }
  const value: NewFinding = {
    severity: severity.value,
    category: category.value,
    title: title.value,
    location: location.value,
    evidence: evidence.value,
    fix: fix.value,
  };
  return { value, issues };
}

/** Validates each item on its own; `index` is the position in the batch. */
export function validateFindings(items: readonly unknown[]): {
  valid: { index: number; value: NewFinding }[];
  refused: ItemRefusal[];
} {
  const valid: { index: number; value: NewFinding }[] = [];
  const refused: ItemRefusal[] = [];
  items.forEach((item, index) => {
    const { value, issues } = parseOne(item);
    if (value === undefined) refused.push({ index, code: "invalid-finding", issues });
    else valid.push({ index, value });
  });
  return { valid, refused };
}
