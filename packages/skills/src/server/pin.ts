import { domainError, err, ok, type Async, type Result } from "@livespec/contracts";
import { resolveSkillSet } from "../domain/resolve-set.ts";
import { parseSkill } from "../domain/skill-format.ts";
import type {
  InvalidSkill,
  PrepareRequest,
  ResolvedSet,
  SetCandidate,
  SnapshotFile,
} from "../domain/values.ts";
import { readRepos, type SkillLibraryDeps } from "./deps.ts";
import { nonEmptyFiles } from "./source-support.ts";

export type Pinned = SetCandidate & { files: readonly SnapshotFile[] };

type Pack = { candidates: readonly SetCandidate[]; files: Map<string, readonly SnapshotFile[]> };

/** Reads and parses the pack skills; none when the request has no pack. */
async function packCandidates(
  deps: SkillLibraryDeps,
  req: PrepareRequest,
): Promise<Result<Pack, ReturnType<typeof domainError<"pack-not-found" | "invalid-skill">>>> {
  const empty: Pack = { candidates: [], files: new Map() };
  if (req.pack === undefined) return ok(empty);
  const listed = await deps.pack.skillsFor({
    packVersionId: req.pack.versionId,
    phaseId: req.pack.phaseId,
    role: req.role,
  });
  if (!listed.ok) {
    return err(domainError("pack-not-found", `unknown pack version ${req.pack.versionId}`));
  }
  const candidates: SetCandidate[] = [];
  const files = new Map<string, readonly SnapshotFile[]>();
  for (const skill of listed.value) {
    const parsed = parseSkill("", skill.files, deps.codec);
    if (!parsed.ok) return err(packInvalid(parsed.error, skill.name));
    const p = parsed.value;
    if (p.name !== skill.name) {
      return err(
        domainError(
          "invalid-skill",
          `pack skill reported as ${skill.name} declares name ${p.name} in its front matter`,
          { reportedName: skill.name, declaredName: p.name },
        ),
      );
    }
    candidates.push({ name: p.name, kind: "workflow", version: null, contentHash: p.contentHash });
    files.set(p.name, p.files);
  }
  return ok({ candidates, files });
}

const packInvalid = (error: InvalidSkill, name: string) =>
  domainError("invalid-skill", `pack skill ${name} is invalid`, { ...error.details });

/** Resolves the session's skill set and pins each skill with its files. */
export async function pinSet(
  deps: SkillLibraryDeps,
  req: PrepareRequest,
): Async<{ set: ResolvedSet; pinned: readonly Pinned[] }, "pack-not-found" | "invalid-skill"> {
  const pack = await packCandidates(deps, req);
  if (!pack.ok) return pack;
  const repo = readRepos(deps.db);
  const shared = (await repo.latestVersions()).map((v): SetCandidate => ({
    name: v.name,
    kind: "shared",
    version: v.version,
    contentHash: v.contentHash,
  }));
  const set = resolveSkillSet({
    pack: pack.value.candidates,
    shared,
    settings: await repo.settings(req.projectId),
    role: req.role,
    ...(req.phaseKind === undefined ? {} : { phaseKind: req.phaseKind }),
  });
  const pinned: Pinned[] = [];
  for (const c of set.skills) {
    const files = nonEmptyFiles(
      c.contentHash,
      c.kind === "workflow"
        ? (pack.value.files.get(c.name) ?? [])
        : await repo.readFiles(c.contentHash),
    );
    pinned.push({ ...c, files });
  }
  return ok({ set, pinned });
}
