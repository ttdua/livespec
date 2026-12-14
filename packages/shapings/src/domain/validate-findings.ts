import { isOneOf, isRecord, type Result } from "@livespec/contracts";
import { finish, invalidShaping, joinPath, text, unknownFields } from "./issues.ts";
import {
  FINDING_STATUSES,
  type Evidence,
  type Finding,
  type InvalidShaping,
  type ShapingIssue,
} from "./shaping.ts";

export type NewFinding = Omit<Finding, "seq" | "round" | "recordedAt">;

function oneEvidence(raw: unknown, path: string, issues: ShapingIssue[]): Evidence | undefined {
  if (!isRecord(raw)) {
    issues.push({ path, message: "must be an object" });
    return undefined;
  }
  switch (raw.kind) {
    case "file": {
      unknownFields(raw, ["kind", "path", "line"], path, issues);
      const file = text(raw.path, joinPath(path, "path"), issues);
      const line = raw.line;
      if (typeof line !== "number" || !Number.isInteger(line) || line < 1) {
        issues.push({ path: joinPath(path, "line"), message: "must be a positive integer" });
      }
      return { kind: "file", path: file, line: typeof line === "number" ? line : 0 };
    }
    case "command": {
      unknownFields(raw, ["kind", "command", "output"], path, issues);
      const command = text(raw.command, joinPath(path, "command"), issues);
      if (typeof raw.output !== "string") {
        issues.push({ path: joinPath(path, "output"), message: "must be a string" });
      }
      return { kind: "command", command, output: typeof raw.output === "string" ? raw.output : "" };
    }
    case "link": {
      unknownFields(raw, ["kind", "url"], path, issues);
      return { kind: "link", url: text(raw.url, joinPath(path, "url"), issues) };
    }
    default:
      issues.push({ path: joinPath(path, "kind"), message: "must be file, command or link" });
      return undefined;
  }
}

function oneFinding(raw: unknown, path: string, issues: ShapingIssue[]): NewFinding | undefined {
  if (!isRecord(raw)) {
    issues.push({ path, message: "must be an object" });
    return undefined;
  }
  unknownFields(raw, ["claim", "status", "evidence"], path, issues);
  const claim = text(raw.claim, joinPath(path, "claim"), issues);
  const status = isOneOf(FINDING_STATUSES, raw.status) ? raw.status : undefined;
  if (status === undefined) {
    issues.push({
      path: joinPath(path, "status"),
      message: `must be one of ${FINDING_STATUSES.join(", ")}`,
    });
  }
  const evidencePath = joinPath(path, "evidence");
  const evidence: Evidence[] = [];
  if (!Array.isArray(raw.evidence) || raw.evidence.length === 0) {
    issues.push({ path: evidencePath, message: "must hold at least one evidence item" });
  } else {
    raw.evidence.forEach((item, i) => {
      const e = oneEvidence(item, joinPath(evidencePath, i), issues);
      if (e) evidence.push(e);
    });
  }
  return status === undefined ? undefined : { claim, status, evidence };
}

export function validateFindings(raw: unknown): Result<readonly NewFinding[], InvalidShaping> {
  const issues: ShapingIssue[] = [];
  const out: NewFinding[] = [];
  if (!Array.isArray(raw) || raw.length === 0) {
    issues.push({ path: "findings", message: "must be a non-empty list of findings" });
  } else {
    raw.forEach((item, i) => {
      const f = oneFinding(item, joinPath("findings", i), issues);
      if (f) out.push(f);
    });
  }
  return finish(issues, out, invalidShaping);
}
