import type { PhaseEntries } from "@livespec/changes";
import { domainError, err, ok, type Async } from "@livespec/contracts";
import type { PackPhase, PackRecord, PackRepository, PackVersion } from "@livespec/packs";
import { renderPhaseEntry, type PhaseContext, type PhaseSkill } from "@livespec/prompts";
import { contentHash, type Materialiser, type SkillCodec } from "@livespec/skills";

const BUNDLED_REPO = "addyosmani/agent-skills";

const segment = (s: string): string => s.replaceAll(/[^A-Za-z0-9._-]/g, "-");

/** `<owner>/<repo>` of a pack for the phase entry: bundled and git packs by origin, others `local/<name>`. */
export function packRepoOf(pack: PackRecord): string {
  const { source } = pack;
  if (source.kind === "bundled") return BUNDLED_REPO;
  if (source.kind === "git") {
    const parts = source.url.split(/[/:]/).filter((p) => p !== "");
    const repo = parts.at(-1)?.replace(/\.git$/, "");
    const owner = parts.at(-2);
    if (owner !== undefined && repo !== undefined && repo !== "") {
      return `${segment(owner)}/${segment(repo)}`;
    }
  }
  return `local/${segment(pack.name)}`;
}

const unavailable = (message: string) => err(domainError("unavailable", message));

export type PhasePackDeps = {
  readonly packs: Pick<PackRepository, "version" | "findPack">;
  readonly materialiser: Materialiser;
  readonly codec: SkillCodec;
};

export type PinnedPhase = {
  readonly version: PackVersion;
  readonly phase: PackPhase;
  /** `<owner>/<repo>` of the pack. */
  readonly packRepo: string;
};

/** A phase of a stored pack version. */
export async function pinnedPhaseOf(
  packs: PhasePackDeps["packs"],
  versionId: string,
  phaseId: string,
): Async<PinnedPhase, "unavailable"> {
  const version = await packs.version(versionId);
  if (version === undefined) return unavailable("pinned pack version not found");
  const pack = await packs.findPack(version.packId);
  if (pack === undefined) return unavailable("pinned pack not found");
  const phase = version.manifest.phases.find((p) => p.id === phaseId);
  if (phase === undefined) return unavailable("phase not in the pinned pack");
  return ok({ version, phase, packRepo: packRepoOf(pack) });
}

/** The part of a pack phase that prompts show. */
export const phaseFactsOf = (phase: PackPhase): PhaseContext["phase"] => ({
  id: phase.id,
  kind: phase.kind,
  gate: phase.gate,
  checks: phase.checks,
  fragments: phase.fragments,
});

/** Writes the wanted skills of the version to disk; names missing from it are skipped. */
export async function materialiseSkills(
  d: PhasePackDeps,
  version: PackVersion,
  wanted: readonly Pick<PhaseSkill, "name" | "required">[],
): Promise<readonly PhaseSkill[]> {
  const byName = new Map(version.skills.map((s) => [s.name, s]));
  const skills: PhaseSkill[] = [];
  for (const { name, required } of wanted) {
    const skill = byName.get(name);
    if (skill === undefined) continue;
    const path = await d.materialiser.ensure({
      name,
      contentHash: contentHash(skill.files, d.codec),
      files: skill.files,
    });
    skills.push({ name, path, required });
  }
  return skills;
}

/** Renders the phase entry from the change's pinned pack version; skills missing from it are skipped. */
export function phaseEntriesOf(d: PhasePackDeps): PhaseEntries {
  return {
    render: async ({ change, phase, returnedFrom }) => {
      if (change.state.stage !== "started") return unavailable("change is not started");
      const pinned = await pinnedPhaseOf(d.packs, change.state.pin.versionId, phase.phaseId);
      if (!pinned.ok) return pinned;
      const set = pinned.value.phase.skills.main;
      const wanted = [
        ...(set?.required ?? []).map((name) => ({ name, required: true })),
        ...(set?.optional ?? []).map((name) => ({ name, required: false })),
      ];
      const rendered = renderPhaseEntry({
        phase: phaseFactsOf(pinned.value.phase),
        iteration: phase.iteration,
        packRepo: pinned.value.packRepo,
        role: "main",
        skills: await materialiseSkills(d, pinned.value.version, wanted),
        ...(returnedFrom === undefined ? {} : { returnedFrom }),
      });
      return rendered.ok ? ok(rendered.value) : unavailable("phase entry could not be rendered");
    },
  };
}
