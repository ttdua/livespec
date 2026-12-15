import type { PhaseEntries } from "@livespec/changes";
import { domainError, err, ok } from "@livespec/contracts";
import type { PackRecord, PackRepository } from "@livespec/packs";
import { renderPhaseEntry, type PhaseSkill } from "@livespec/prompts";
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

/** Renders the phase entry from the change's pinned pack version; skills missing from it are skipped. */
export function phaseEntriesOf(d: {
  packs: Pick<PackRepository, "version" | "findPack">;
  materialiser: Materialiser;
  codec: SkillCodec;
}): PhaseEntries {
  return {
    render: async ({ change, phase, returnedFrom }) => {
      if (change.state.stage !== "started") return unavailable("change is not started");
      const version = await d.packs.version(change.state.pin.versionId);
      if (version === undefined) return unavailable("pinned pack version not found");
      const pack = await d.packs.findPack(version.packId);
      if (pack === undefined) return unavailable("pinned pack not found");
      const manifestPhase = version.manifest.phases.find((p) => p.id === phase.phaseId);
      if (manifestPhase === undefined) return unavailable("phase not in the pinned pack");
      const set = manifestPhase.skills.main;
      const byName = new Map(version.skills.map((s) => [s.name, s]));
      const wanted = [
        ...(set?.required ?? []).map((name) => ({ name, required: true })),
        ...(set?.optional ?? []).map((name) => ({ name, required: false })),
      ];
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
      const rendered = renderPhaseEntry({
        phase: {
          id: manifestPhase.id,
          kind: manifestPhase.kind,
          gate: manifestPhase.gate,
          checks: manifestPhase.checks,
          fragments: manifestPhase.fragments,
        },
        iteration: phase.iteration,
        packRepo: packRepoOf(pack),
        role: "main",
        skills,
        ...(returnedFrom === undefined ? {} : { returnedFrom }),
      });
      return rendered.ok ? ok(rendered.value) : unavailable("phase entry could not be rendered");
    },
  };
}
