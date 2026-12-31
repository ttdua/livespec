import {
  PRIORITIES,
  isOneOf,
  isRecord,
  parseId,
  type ChangeId,
  type Result,
} from "@livespec/contracts";
import { checkGraph, dependencies } from "./brief-graph.ts";
import { finish, invalidBrief, joinPath, strings, text, unknownFields } from "./issues.ts";
import { baseNameProblem } from "./names.ts";
import type { Amendment, Brief, InvalidBrief, ProposedChange, ShapingIssue } from "./shaping.ts";

export type BriefContext = Readonly<{ coverable: ReadonlySet<number> }>;

function covers(raw: unknown, path: string, ctx: BriefContext, issues: ShapingIssue[]): number[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) {
    issues.push({ path, message: "must be a list of issue numbers" });
    return [];
  }
  const out: number[] = [];
  raw.forEach((n, i) => {
    const at = joinPath(path, i);
    if (typeof n !== "number" || !ctx.coverable.has(n)) {
      issues.push({ path: at, message: "must be an issue source or a related issue" });
    } else out.push(n);
  });
  return out;
}

function proposed(
  raw: unknown,
  path: string,
  ctx: BriefContext,
  issues: ShapingIssue[],
): ProposedChange {
  const item = isRecord(raw) ? raw : {};
  if (!isRecord(raw)) issues.push({ path, message: "must be an object" });
  unknownFields(
    item,
    [
      "base",
      "intent",
      "scope",
      "outOfScope",
      "affected",
      "constraints",
      "openQuestions",
      "priority",
      "dependsOn",
      "tags",
      "covers",
    ],
    path,
    issues,
  );
  const problem = baseNameProblem(item.base);
  if (problem !== undefined) issues.push({ path: joinPath(path, "base"), message: problem });
  const requested = item.priority ?? "normal";
  if (!isOneOf(PRIORITIES, requested)) {
    issues.push({
      path: joinPath(path, "priority"),
      message: `must be one of ${PRIORITIES.join(", ")}`,
    });
  }
  return {
    base: typeof item.base === "string" ? item.base : "",
    intent: text(item.intent, joinPath(path, "intent"), issues),
    scope: text(item.scope, joinPath(path, "scope"), issues),
    outOfScope: text(item.outOfScope, joinPath(path, "outOfScope"), issues),
    affected: strings(item.affected, joinPath(path, "affected"), issues),
    constraints: strings(item.constraints, joinPath(path, "constraints"), issues),
    openQuestions: strings(item.openQuestions, joinPath(path, "openQuestions"), issues),
    priority: isOneOf(PRIORITIES, requested) ? requested : "normal",
    dependsOn: dependencies(item.dependsOn, joinPath(path, "dependsOn"), issues),
    tags: strings(item.tags, joinPath(path, "tags"), issues),
    covers: covers(item.covers, joinPath(path, "covers"), ctx, issues),
  };
}

function amendment(
  raw: unknown,
  path: string,
  ctx: BriefContext,
  issues: ShapingIssue[],
): Amendment | undefined {
  const item = isRecord(raw) ? raw : {};
  if (!isRecord(raw)) issues.push({ path, message: "must be an object" });
  unknownFields(item, ["changeId", "note", "covers"], path, issues);
  const parsed = typeof item.changeId === "string" ? parseId("change", item.changeId) : undefined;
  const note = text(item.note, joinPath(path, "note"), issues);
  const covered = covers(item.covers, joinPath(path, "covers"), ctx, issues);
  if (parsed?.ok !== true) {
    issues.push({ path: joinPath(path, "changeId"), message: "must be a valid change id" });
    return undefined;
  }
  return { changeId: parsed.value, note, covers: covered };
}

/** Amendments in order; an unreadable one is reported and skipped, a repeated change refused. */
function amendments(raw: unknown, ctx: BriefContext, issues: ShapingIssue[]): Amendment[] {
  const out: Amendment[] = [];
  const first = new Map<ChangeId, number>();
  list(raw, "amendments", issues, (item, at, i) => {
    const a = amendment(item, at, ctx, issues);
    if (a === undefined) return;
    const earlier = first.get(a.changeId);
    if (earlier === undefined) first.set(a.changeId, i);
    else {
      issues.push({
        path: joinPath(at, "changeId"),
        message: `duplicates amendments.${earlier}.changeId`,
      });
    }
    out.push(a);
  });
  return out;
}

function list<T>(
  raw: unknown,
  path: string,
  issues: ShapingIssue[],
  each: (item: unknown, at: string, index: number) => T,
): T[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) {
    issues.push({ path, message: "must be a list" });
    return [];
  }
  return raw.map((item, i) => each(item, joinPath(path, i), i));
}

export function validateBrief(raw: unknown, ctx: BriefContext): Result<Brief, InvalidBrief> {
  const issues: ShapingIssue[] = [];
  const input = isRecord(raw) ? raw : {};
  if (!isRecord(raw)) issues.push({ path: "", message: "must be an object" });
  unknownFields(input, ["decisions", "changes", "amendments", "noChangeReason"], "", issues);
  const decisions = strings(input.decisions, "decisions", issues);
  const changes = list(input.changes, "changes", issues, (r, at) => proposed(r, at, ctx, issues));
  const amended = amendments(input.amendments, ctx, issues);
  checkGraph(changes, issues);
  const reason = input.noChangeReason;
  const empty = changes.length === 0 && amended.length === 0;
  if (reason !== undefined && typeof reason !== "string") {
    issues.push({ path: "noChangeReason", message: "must be a string" });
  } else if (empty && (reason === undefined || reason.trim() === "")) {
    issues.push({
      path: "noChangeReason",
      message: "is required when the brief proposes no change",
    });
  } else if (!empty && reason !== undefined) {
    issues.push({
      path: "noChangeReason",
      message: "must be absent when the brief proposes changes",
    });
  }
  return finish(
    issues,
    {
      decisions,
      changes,
      amendments: amended,
      ...(typeof reason === "string" && empty ? { noChangeReason: reason } : {}),
    },
    invalidBrief,
  );
}
