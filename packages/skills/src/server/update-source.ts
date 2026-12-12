import { domainError, err, ok, type Async } from "@livespec/contracts";
import { discoverSkills } from "../domain/discover.ts";
import { diffUpdate } from "../domain/update-diff.ts";
import type { ParsedSkill, SourceRecord, UpdateDiff, UpdateResult } from "../domain/values.ts";
import type { SkillsRepository } from "../store/index.ts";
import { readRepos, type SkillLibraryDeps } from "./deps.ts";
import { inUnit, logSourceFailure, sourceRevision, storeVersion } from "./source-support.ts";
import type { ImportErrorCode } from "./skill-library.ts";

type UpdateError = ImportErrorCode | "source-not-found";

/** Runs the whole update; the caller serialises it with imports. */
export async function updateSource(
  deps: SkillLibraryDeps,
  id: number,
): Async<UpdateResult, UpdateError> {
  const repo = readRepos(deps.db);
  const source = await repo.findSource(id);
  if (source === undefined) return err(domainError("source-not-found", `unknown source ${id}`));
  const result = await run(deps, repo, source);
  if (!result.ok) logSourceFailure(deps, source.spec, result.error);
  return result;
}

async function run(
  deps: SkillLibraryDeps,
  repo: SkillsRepository,
  source: SourceRecord,
): Async<UpdateResult, UpdateError> {
  const fetched = await deps.fetcher.fetch(source.spec);
  if (!fetched.ok) return fetched;
  const found = discoverSkills(fetched.value, deps.codec);
  if (!found.ok) return found;
  const skills = found.value;
  const current = await currentSkills(repo, source.id);
  const diff = diffUpdate(current, skills);
  for (const name of diff.added) {
    if ((await repo.findSkill(name)) !== undefined) {
      return err(domainError("name-taken", `skill name ${name} belongs to another source`));
    }
  }
  const revision = sourceRevision(deps, fetched.value, skills);
  await write(deps, { source, skills, diff, revision });
  return ok({ ...diff, status: isNoop(diff) ? "already-up-to-date" : "updated" });
}

const isNoop = (d: UpdateDiff): boolean =>
  d.added.length + d.updated.length + d.orphaned.length + d.restored.length === 0;

async function currentSkills(repo: SkillsRepository, sourceId: number) {
  const latest = new Map((await repo.latestVersions()).map((v) => [v.name, v.contentHash]));
  return (await repo.listSkillsOfSource(sourceId)).map((s) => ({
    name: s.name,
    latestHash: latest.get(s.name) ?? "",
    orphaned: s.orphaned,
  }));
}

async function write(
  deps: SkillLibraryDeps,
  u: {
    source: SourceRecord;
    skills: readonly ParsedSkill[];
    diff: UpdateDiff;
    revision: string;
  },
): Promise<void> {
  const at = deps.clock.now();
  const byName = new Map(u.skills.map((s) => [s.name, s]));
  const parsed = (name: string): ParsedSkill => {
    const s = byName.get(name);
    if (s === undefined)
      throw new Error(`update diff names a skill missing from the source: ${name}`);
    return s;
  };
  await inUnit(deps, async (tx) => {
    for (const name of u.diff.added) {
      const s = parsed(name);
      await tx.insertSkill({
        name,
        description: s.description,
        kind: "shared",
        sourceId: u.source.id,
        latestVersion: 0,
        orphaned: false,
      });
      await storeVersion(tx, s, u.revision, at);
    }
    for (const name of u.diff.updated) await storeVersion(tx, parsed(name), u.revision, at);
    for (const name of [...u.diff.updated, ...u.diff.restored]) {
      await tx.setDescription(name, parsed(name).description);
    }
    for (const name of u.diff.orphaned) await tx.setOrphaned(name, true);
    for (const name of u.diff.restored) await tx.setOrphaned(name, false);
    await tx.setSourceRevision(u.source.id, u.revision, at);
  });
}
