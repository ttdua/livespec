import { domainError, err, isRecord, ok, type Result } from "@livespec/contracts";
import { contentHash } from "./content-hash.ts";
import {
  MAX_DESCRIPTION_LENGTH,
  MAX_FRONT_MATTER_BYTES,
  MAX_NAME_LENGTH,
  MAX_SKILL_BYTES,
  MAX_SKILL_FILES,
  NAME_PATTERN,
  type InvalidSkill,
  type ParsedSkill,
  type SkillCodec,
  type SkillIssue,
  type SnapshotFile,
} from "./values.ts";

const SKILL_FILE = "SKILL.md";

export function invalidSkill(issues: readonly SkillIssue[]): InvalidSkill {
  const first = issues[0];
  const message = first ? `${first.path}: ${first.message}` : "invalid skill";
  return { ...domainError("invalid-skill", message), details: { issues } };
}

/** A snapshot path is POSIX, relative, with no `.`/`..`, backslash, NUL or empty segment. */
export function isSafePath(path: string): boolean {
  if (path === "" || path.startsWith("/") || path.includes("\\") || path.includes("\0")) {
    return false;
  }
  return path.split("/").every((s) => s !== "" && s !== "." && s !== "..");
}

function extractFrontMatter(raw: string): string | null {
  const text = raw.startsWith("\uFEFF") ? raw.slice(1) : raw;
  const lines = text.split(/\r?\n/);
  if (lines[0]?.trimEnd() !== "---") return null;
  const end = lines.findIndex((l, i) => i > 0 && l.trimEnd() === "---");
  return end < 0 ? null : lines.slice(1, end).join("\n");
}

function fieldIssues(meta: Readonly<Record<string, unknown>>): SkillIssue[] {
  const issues: SkillIssue[] = [];
  const { name, description } = meta;
  if (typeof name !== "string" || name.length === 0 || name.length > MAX_NAME_LENGTH) {
    issues.push({
      path: `${SKILL_FILE}#name`,
      message: `name must be a string of 1 to ${MAX_NAME_LENGTH} characters`,
    });
  } else if (!NAME_PATTERN.test(name)) {
    issues.push({
      path: `${SKILL_FILE}#name`,
      message: "name must use [a-z0-9-] without a leading, trailing or doubled hyphen",
    });
  }
  if (
    typeof description !== "string" ||
    description.trim().length === 0 ||
    description.length > MAX_DESCRIPTION_LENGTH
  ) {
    issues.push({
      path: `${SKILL_FILE}#description`,
      message: `description must be a non-empty string of at most ${MAX_DESCRIPTION_LENGTH} characters`,
    });
  }
  return issues;
}

function parseMeta(
  skillMd: SnapshotFile,
  codec: SkillCodec,
): Result<Readonly<Record<string, unknown>>, SkillIssue> {
  const front = extractFrontMatter(new TextDecoder().decode(skillMd.bytes));
  if (front === null) return err({ path: SKILL_FILE, message: "missing front matter" });
  if (new TextEncoder().encode(front).length > MAX_FRONT_MATTER_BYTES) {
    return err({ path: SKILL_FILE, message: "front matter exceeds 64 KiB" });
  }
  let meta: unknown;
  try {
    meta = codec.parseYaml(front);
  } catch {
    return err({ path: SKILL_FILE, message: "front matter is not valid YAML" });
  }
  if (!isRecord(meta)) {
    return err({ path: SKILL_FILE, message: "front matter must be a YAML mapping" });
  }
  return ok(meta);
}

function fileIssues(files: readonly SnapshotFile[]): SkillIssue[] {
  const issues: SkillIssue[] = [];
  if (files.length > MAX_SKILL_FILES) {
    issues.push({ path: SKILL_FILE, message: `skill has more than ${MAX_SKILL_FILES} files` });
  }
  const bytes = files.reduce((n, f) => n + f.bytes.length, 0);
  if (bytes > MAX_SKILL_BYTES) {
    issues.push({ path: SKILL_FILE, message: "skill is larger than 5 MiB" });
  }
  for (const f of files) {
    if (!isSafePath(f.path)) issues.push({ path: f.path, message: "invalid file path" });
  }
  return [...issues, ...collisionIssues(files)];
}

/** A later path collides with an earlier one when they match case-insensitively or one is a folder of the other. */
function collisionIssues(files: readonly SnapshotFile[]): SkillIssue[] {
  const issues: SkillIssue[] = [];
  const seen: string[] = [];
  for (const f of files) {
    const lower = f.path.toLowerCase();
    const clash = seen.find((p) => {
      const other = p.toLowerCase();
      return other === lower || lower.startsWith(`${other}/`) || other.startsWith(`${lower}/`);
    });
    if (clash !== undefined) {
      issues.push({ path: f.path, message: `path collides with ${clash}` });
    }
    seen.push(f.path);
  }
  return issues;
}

/** `files` are relative to the skill folder; `dir` is the folder's path inside the snapshot. */
export function parseSkill(
  dir: string,
  files: readonly SnapshotFile[],
  codec: SkillCodec,
): Result<ParsedSkill, InvalidSkill> {
  const structural = fileIssues(files);
  if (structural.length > 0) return err(invalidSkill(structural));
  const skillMd = files.find((f) => f.path === SKILL_FILE);
  if (!skillMd) return err(invalidSkill([{ path: SKILL_FILE, message: "missing SKILL.md" }]));
  const meta = parseMeta(skillMd, codec);
  if (!meta.ok) return err(invalidSkill([meta.error]));
  const issues = fieldIssues(meta.value);
  if (issues.length > 0) return err(invalidSkill(issues));
  const { name, description } = meta.value;
  // fieldIssues proved both are strings; this narrows them for the type checker.
  if (typeof name !== "string" || typeof description !== "string") {
    return err(invalidSkill([{ path: SKILL_FILE, message: "name and description are required" }]));
  }
  return ok({
    name,
    description,
    dir,
    files,
    contentHash: contentHash(files, codec),
  });
}
