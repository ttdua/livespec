import {
  CAPABILITY_TAGS,
  err,
  isOneOf,
  isRecord,
  ok,
  parseId,
  type CapabilityTag,
  type Result,
} from "@livespec/contracts";
import {
  CONTROL,
  finish,
  invalidShaping,
  issueNumber,
  joinPath,
  text,
  unknownFields,
} from "./issues.ts";
import type { InvalidShaping, OpenShaping, ShapingIssue, ShapingSource } from "./shaping.ts";

const OPEN_KNOWN = ["projectId", "title", "sources", "key"];
export const SOURCE_CONTENT_MAX = 20_000;
const EXTRA_FIELDS = ["content", "tags"];

function optionalContent(raw: unknown, path: string, issues: ShapingIssue[]): string | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw === "string" && raw !== "" && raw.length <= SOURCE_CONTENT_MAX) return raw;
  issues.push({
    path,
    message: `must be a non-empty string of at most ${SOURCE_CONTENT_MAX} characters`,
  });
  return undefined;
}

function optionalTags(
  raw: unknown,
  path: string,
  issues: ShapingIssue[],
): readonly CapabilityTag[] | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw)) {
    issues.push({ path, message: "must be a list of capability tags" });
    return undefined;
  }
  const out: CapabilityTag[] = [];
  raw.forEach((tag, i) => {
    const at = joinPath(path, i);
    if (!isOneOf(CAPABILITY_TAGS, tag))
      issues.push({ path: at, message: "must be a capability tag" });
    else if (out.includes(tag)) issues.push({ path: at, message: "must not repeat a tag" });
    else out.push(tag);
  });
  return out;
}

function oneSource(raw: unknown, path: string, issues: ShapingIssue[]): ShapingSource | undefined {
  if (!isRecord(raw)) {
    issues.push({ path, message: "must be an object" });
    return undefined;
  }
  const version = text(raw.version, joinPath(path, "version"), issues);
  const content = optionalContent(raw.content, joinPath(path, "content"), issues);
  const tags = optionalTags(raw.tags, joinPath(path, "tags"), issues);
  const extras = {
    ...(content === undefined ? {} : { content }),
    ...(tags === undefined ? {} : { tags }),
  };
  switch (raw.kind) {
    case "issue": {
      unknownFields(raw, ["kind", "number", "version", "title", ...EXTRA_FIELDS], path, issues);
      const number = issueNumber(raw.number, joinPath(path, "number"), issues);
      const title = text(raw.title, joinPath(path, "title"), issues);
      return { kind: "issue", number, version, title, ...extras };
    }
    case "message": {
      unknownFields(raw, ["kind", "messageId", "version", ...EXTRA_FIELDS], path, issues);
      return {
        kind: "message",
        messageId: text(raw.messageId, joinPath(path, "messageId"), issues),
        version,
        ...extras,
      };
    }
    case "reference": {
      unknownFields(raw, ["kind", "ref", "version", ...EXTRA_FIELDS], path, issues);
      return {
        kind: "reference",
        ref: text(raw.ref, joinPath(path, "ref"), issues),
        version,
        ...extras,
      };
    }
    default:
      issues.push({ path: joinPath(path, "kind"), message: "must be issue, message or reference" });
      return undefined;
  }
}

/** A non-empty list of sources; every problem is reported under `path`. */
export function checkSources(
  raw: unknown,
  path: string,
  issues: ShapingIssue[],
): readonly ShapingSource[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    issues.push({ path, message: "must be a non-empty list of sources" });
    return [];
  }
  const out: ShapingSource[] = [];
  raw.forEach((item, i) => {
    const source = oneSource(item, joinPath(path, i), issues);
    if (source) out.push(source);
  });
  return out;
}

export function validateSources(raw: unknown): Result<readonly ShapingSource[], InvalidShaping> {
  const issues: ShapingIssue[] = [];
  const sources = checkSources(raw, "sources", issues);
  return finish(issues, sources, invalidShaping);
}

export function validateOpen(raw: unknown): Result<OpenShaping, InvalidShaping> {
  const issues: ShapingIssue[] = [];
  const input = isRecord(raw) ? raw : {};
  if (!isRecord(raw)) issues.push({ path: "", message: "must be an object" });
  unknownFields(input, OPEN_KNOWN, "", issues);
  const parsed =
    typeof input.projectId === "string" ? parseId("project", input.projectId) : undefined;
  if (parsed?.ok !== true)
    issues.push({ path: "projectId", message: "must be a valid project id" });
  const title = text(input.title, "title", issues);
  const sources = checkSources(input.sources, "sources", issues);
  const key = input.key;
  if (key !== undefined && (typeof key !== "string" || key === "" || CONTROL.test(key))) {
    issues.push({ path: "key", message: "must be a non-empty string" });
  }
  if (issues.length > 0 || parsed?.ok !== true) return err(invalidShaping(issues));
  return ok({
    projectId: parsed.value,
    title,
    sources,
    ...(typeof key === "string" ? { key } : {}),
  });
}
