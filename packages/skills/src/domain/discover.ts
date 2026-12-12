import { domainError, err, ok, type DomainError, type Result } from "@livespec/contracts";
import { invalidSkill, isSafePath, parseSkill } from "./skill-format.ts";
import type {
  InvalidSkill,
  ParsedSkill,
  SkillCodec,
  SkillIssue,
  Snapshot,
  SnapshotFile,
} from "./values.ts";

const SKILL_FILE = "SKILL.md";

function skillDirs(files: readonly SnapshotFile[]): string[] {
  return files
    .filter((f) => f.path === SKILL_FILE || f.path.endsWith(`/${SKILL_FILE}`))
    .map((f) => f.path.slice(0, Math.max(0, f.path.length - SKILL_FILE.length - 1)))
    .toSorted();
}

function within(dir: string, path: string): boolean {
  return dir === "" || path.startsWith(`${dir}/`);
}

/** The deepest skill folder that contains `path` owns it. */
function owner(dirs: readonly string[], path: string): string | undefined {
  return dirs.filter((d) => within(d, path)).toSorted((a, b) => b.length - a.length)[0];
}

function splitByOwner(files: readonly SnapshotFile[], dirs: readonly string[]) {
  const groups = new Map<string, SnapshotFile[]>(dirs.map((d) => [d, []]));
  for (const f of files) {
    const dir = owner(dirs, f.path);
    if (dir === undefined) continue;
    const rel = dir === "" ? f.path : f.path.slice(dir.length + 1);
    groups.get(dir)?.push({ path: rel, bytes: f.bytes });
  }
  return groups;
}

const prefixed = (dir: string, path: string) => (dir === "" ? path : `${dir}/${path}`);

function duplicateIssues(skills: readonly ParsedSkill[]): SkillIssue[] {
  const byName = new Map<string, ParsedSkill[]>();
  for (const s of skills) byName.set(s.name, [...(byName.get(s.name) ?? []), s]);
  const issues: SkillIssue[] = [];
  for (const [name, group] of byName) {
    if (group.length < 2) continue;
    for (const s of group) {
      issues.push({ path: prefixed(s.dir, "SKILL.md"), message: `duplicate skill name ${name}` });
    }
  }
  return issues;
}

export function discoverSkills(
  snapshot: Snapshot,
  codec: SkillCodec,
): Result<readonly ParsedSkill[], InvalidSkill | DomainError<"no-skills">> {
  const unsafe = snapshot.files.filter((f) => !isSafePath(f.path));
  if (unsafe.length > 0) {
    return err(invalidSkill(unsafe.map((f) => ({ path: f.path, message: "invalid file path" }))));
  }
  const dirs = skillDirs(snapshot.files);
  if (dirs.length === 0) return err(domainError("no-skills", "the source holds no SKILL.md"));
  const skills: ParsedSkill[] = [];
  const issues: SkillIssue[] = [];
  for (const [dir, files] of splitByOwner(snapshot.files, dirs)) {
    const r = parseSkill(dir, files, codec);
    if (r.ok) skills.push(r.value);
    else issues.push(...r.error.details.issues.map((i) => ({ ...i, path: prefixed(dir, i.path) })));
  }
  issues.push(...duplicateIssues(skills));
  if (issues.length > 0) return err(invalidSkill(issues));
  return ok(skills);
}
