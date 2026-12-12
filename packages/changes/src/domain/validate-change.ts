import {
  PRIORITIES,
  err,
  ok,
  parseId,
  domainError,
  isOneOf,
  type ChangeId,
  type DomainError,
  type Priority,
  type ProjectId,
  type Result,
  type ShapingId,
} from "@livespec/contracts";
import type { ContextPackage } from "./change.ts";
import { MAX_NAME_LENGTH, NAME_PATTERN } from "./names.ts";

export type NewChange = Readonly<{
  projectId: ProjectId;
  base: string;
  priority: Priority;
  dependsOn: readonly ChangeId[];
  followUpOf?: ChangeId;
  shapingId?: ShapingId;
  context: ContextPackage;
  key?: string;
}>;

export type ChangeIssue = Readonly<{ path: string; message: string }>;

export type InvalidChange = DomainError<"invalid-change"> & {
  readonly details: { readonly issues: readonly ChangeIssue[] };
};

type Obj = Readonly<Record<string, unknown>>;
const isObject = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const CONTROL = /\p{Cc}/u;
const KNOWN = [
  "projectId",
  "base",
  "name",
  "priority",
  "dependsOn",
  "followUpOf",
  "shapingId",
  "context",
  "key",
];
const CONTEXT_KNOWN = ["summary", "references", "notes"];

function strings(raw: unknown, path: string, issues: ChangeIssue[]): readonly string[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw) || raw.some((v) => typeof v !== "string")) {
    issues.push({ path, message: "must be a list of strings" });
    return [];
  }
  return raw as string[];
}

function idField<K extends "project" | "change" | "shaping">(
  kind: K,
  raw: unknown,
  path: string,
  issues: ChangeIssue[],
) {
  const parsed = typeof raw === "string" ? parseId(kind, raw) : undefined;
  if (parsed?.ok) return parsed.value;
  issues.push({ path, message: `must be a valid ${kind} id` });
  return undefined;
}

function checkContext(raw: unknown, issues: ChangeIssue[]): ContextPackage {
  const ctx: Obj = isObject(raw) ? raw : {};
  if (!isObject(raw)) issues.push({ path: "context", message: "must be an object" });
  for (const k of Object.keys(ctx)) {
    if (!CONTEXT_KNOWN.includes(k)) issues.push({ path: `context.${k}`, message: "unknown field" });
  }
  const summary = ctx.summary;
  if (typeof summary !== "string" || summary.trim() === "") {
    issues.push({ path: "context.summary", message: "must be a non-empty string" });
  }
  return {
    summary: typeof summary === "string" ? summary : "",
    references: strings(ctx.references, "context.references", issues),
    notes: strings(ctx.notes, "context.notes", issues),
  };
}

function checkBase(raw: unknown, issues: ChangeIssue[]): string {
  if (typeof raw !== "string" || !NAME_PATTERN.test(raw)) {
    issues.push({ path: "name", message: "must match ^[a-z0-9]+(-[a-z0-9]+)*$" });
  } else if (raw.length > MAX_NAME_LENGTH) {
    issues.push({ path: "name", message: `must be at most ${MAX_NAME_LENGTH} characters` });
  }
  return typeof raw === "string" ? raw : "";
}

function checkDependsOn(raw: unknown, issues: ChangeIssue[]): readonly ChangeId[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) {
    issues.push({ path: "dependsOn", message: "must be a list of change ids" });
    return [];
  }
  const ids: ChangeId[] = [];
  raw.forEach((v, i) => {
    const id = idField("change", v, `dependsOn.${i}`, issues);
    if (id) ids.push(id);
  });
  return ids;
}

export function validateNewChange(input: unknown): Result<NewChange, InvalidChange> {
  const issues: ChangeIssue[] = [];
  const raw: Obj = isObject(input) ? input : {};
  if (!isObject(input)) issues.push({ path: "", message: "must be an object" });
  for (const k of Object.keys(raw)) {
    if (!KNOWN.includes(k)) issues.push({ path: k, message: "unknown field" });
  }
  const projectId = idField("project", raw.projectId, "projectId", issues);
  const base = checkBase(raw.base ?? raw.name, issues);
  const priority = raw.priority ?? "normal";
  if (!isOneOf(PRIORITIES, priority)) {
    issues.push({ path: "priority", message: `must be one of ${PRIORITIES.join(", ")}` });
  }
  const dependsOn = checkDependsOn(raw.dependsOn, issues);
  const followUpOf =
    raw.followUpOf === undefined
      ? undefined
      : idField("change", raw.followUpOf, "followUpOf", issues);
  const shapingId =
    raw.shapingId === undefined
      ? undefined
      : idField("shaping", raw.shapingId, "shapingId", issues);
  const context = checkContext(raw.context, issues);
  const key = raw.key;
  if (key !== undefined && (typeof key !== "string" || key === "" || CONTROL.test(key))) {
    issues.push({ path: "key", message: "must be a non-empty string" });
  }
  if (issues.length > 0 || !projectId) {
    const summary = issues.map((i) => `${i.path}: ${i.message}`).join("; ");
    return err(
      domainError("invalid-change", `invalid change: ${summary}`, { issues }) as InvalidChange,
    );
  }
  return ok({
    projectId,
    base,
    priority: priority as Priority,
    dependsOn,
    ...(followUpOf ? { followUpOf } : {}),
    ...(shapingId ? { shapingId } : {}),
    context,
    ...(typeof key === "string" ? { key } : {}),
  });
}
