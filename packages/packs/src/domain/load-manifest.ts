import { err, ok, type Result } from "@livespec/contracts";
import { discoverSkills, type PackSkill, type SkillCodec, type Snapshot } from "@livespec/skills";
import {
  invalidManifest,
  skillReferences,
  type InvalidManifest,
  type ManifestIssue,
  type PackManifest,
} from "./manifest.ts";
import { validateManifest } from "./validate-manifest.ts";

export const MANIFEST_FILE = "manifest.yaml";

export type LoadedPack = Readonly<{ manifest: PackManifest; skills: readonly PackSkill[] }>;

function parseManifestFile(
  snapshot: Snapshot,
  codec: SkillCodec,
): Result<unknown, InvalidManifest> {
  const file = snapshot.files.find((f) => f.path === MANIFEST_FILE);
  if (!file) return err(invalidManifest([{ path: "", message: `missing ${MANIFEST_FILE}` }]));
  try {
    return ok(codec.parseYaml(new TextDecoder().decode(file.bytes)));
  } catch (e) {
    const reason = e instanceof Error ? e.message : String(e);
    return err(invalidManifest([{ path: "", message: `unparsable YAML: ${reason}` }]));
  }
}

function missingSkillIssues(
  manifest: PackManifest,
  skills: readonly PackSkill[],
): readonly ManifestIssue[] {
  const names = new Set(skills.map((s) => s.name));
  return skillReferences(manifest)
    .filter((r) => !names.has(r.name))
    .map((r) => ({ path: r.path, message: `skill ${r.name} is not in the pack` }));
}

export function loadManifest(
  snapshot: Snapshot,
  codec: SkillCodec,
): Result<LoadedPack, InvalidManifest> {
  const text = parseManifestFile(snapshot, codec);
  if (!text.ok) return text;
  const manifest = validateManifest(text.value);
  if (!manifest.ok) return manifest;
  const discovered = discoverSkills(snapshot, codec);
  if (!discovered.ok) {
    const { error } = discovered;
    return err(
      invalidManifest(
        error.code === "invalid-skill"
          ? error.details.issues
          : [{ path: "", message: error.message }],
      ),
    );
  }
  const skills: readonly PackSkill[] = discovered.value.map((s) => ({
    name: s.name,
    description: s.description,
    files: s.files,
  }));
  const missing = missingSkillIssues(manifest.value, skills);
  if (missing.length > 0) return err(invalidManifest(missing));
  return ok({ manifest: manifest.value, skills });
}
