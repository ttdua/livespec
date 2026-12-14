import {
  PRIORITIES,
  isOneOf,
  isRecord,
  parseId,
  type ChangeId,
  type Result,
} from "@livespec/contracts";
import { finish, invalidBrief, joinPath, strings, text, unknownFields } from "./issues.ts";
import { baseNameProblem } from "./names.ts";
import type { Amendment, Brief, InvalidBrief, ProposedChange, ShapingIssue } from "./shaping.ts";

export type BriefContext = Readonly<{ coverable: ReadonlySet<number> }>;

type Dependency = ProposedChange["dependsOn"][number];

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

function dependency(raw: unknown, path: string, issues: ShapingIssue[]): Dependency | undefined {
  if (isRecord(raw) && typeof raw.proposed === "number" && Number.isInteger(raw.proposed)) {
    return { proposed: raw.proposed };
  }
  if (isRecord(raw) && typeof raw.change === "string") {
    const parsed = parseId("change", raw.change);
    if (parsed.ok) return { change: parsed.value };
  }
  issues.push({ path, message: "must name a proposed change by index or an existing change id" });
  return undefined;
}

function dependencies(raw: unknown, path: string, issues: ShapingIssue[]): Dependency[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) {
    issues.push({ path, message: "must be a list" });
    return [];
  }
  const out: Dependency[] = [];
  raw.forEach((d, i) => {
    const dep = dependency(d, joinPath(path, i), issues);
    if (dep) out.push(dep);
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

/** Indexes of proposed changes that sit on a dependency cycle. */
function cyclic(changes: readonly ProposedChange[]): ReadonlySet<number> {
  const edges = changes.map((c) =>
    c.dependsOn.flatMap((d) =>
      "proposed" in d && d.proposed >= 0 && d.proposed < changes.length ? [d.proposed] : [],
    ),
  );
  const onCycle = new Set<number>();
  const reaches = (from: number, target: number, seen: Set<number>): boolean => {
    for (const next of edges[from] ?? []) {
      if (next === target) return true;
      if (seen.has(next)) continue;
      seen.add(next);
      if (reaches(next, target, seen)) return true;
    }
    return false;
  };
  changes.forEach((_, i) => {
    if (reaches(i, i, new Set())) onCycle.add(i);
  });
  return onCycle;
}

function checkGraph(changes: readonly ProposedChange[], issues: ShapingIssue[]): void {
  const seen = new Map<string, number>();
  changes.forEach((c, i) => {
    const first = seen.get(c.base);
    if (first !== undefined && c.base !== "") {
      issues.push({ path: `changes.${i}.base`, message: `duplicates changes.${first}.base` });
    } else seen.set(c.base, i);
    c.dependsOn.forEach((d, j) => {
      if ("proposed" in d && (d.proposed < 0 || d.proposed >= changes.length)) {
        issues.push({ path: `changes.${i}.dependsOn.${j}`, message: "names no proposed change" });
      }
    });
  });
  for (const i of cyclic(changes)) {
    issues.push({
      path: `changes.${i}.dependsOn`,
      message: "proposed dependencies must not form a cycle",
    });
  }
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
