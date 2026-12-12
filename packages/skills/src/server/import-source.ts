import { domainError, err, ok, type Async } from "@livespec/contracts";
import { discoverSkills } from "../domain/discover.ts";
import type { SourceRecord, SourceSpec } from "../domain/values.ts";
import { readRepos, type SkillLibraryDeps } from "./deps.ts";
import {
  inUnit,
  logSourceFailure,
  sourceKey,
  sourceRevision,
  storeVersion,
} from "./source-support.ts";
import type { ImportErrorCode } from "./skill-library.ts";

type Imported = { source: SourceRecord; skills: readonly string[] };

/** Runs the whole import; the caller serialises it with updates. */
export async function importSource(
  deps: SkillLibraryDeps,
  spec: SourceSpec,
): Async<Imported, ImportErrorCode> {
  const result = await run(deps, spec);
  if (!result.ok) logSourceFailure(deps, spec, result.error);
  return result;
}

async function run(deps: SkillLibraryDeps, spec: SourceSpec): Async<Imported, ImportErrorCode> {
  const repo = readRepos(deps.db);
  const key = sourceKey(spec);
  const existing = (await repo.listSources()).find((s) => sourceKey(s.spec) === key);
  if (existing !== undefined) {
    return err(
      domainError("source-exists", "this source is already imported; update it instead", {
        sourceId: existing.id,
      }),
    );
  }
  const fetched = await deps.fetcher.fetch(spec);
  if (!fetched.ok) return fetched;
  const found = discoverSkills(fetched.value, deps.codec);
  if (!found.ok) return found;
  const skills = found.value;
  for (const s of skills) {
    if ((await repo.findSkill(s.name)) !== undefined) {
      return err(domainError("name-taken", `skill name ${s.name} belongs to another source`));
    }
  }
  const revision = sourceRevision(deps, fetched.value, skills);
  const at = deps.clock.now();
  const source = await inUnit(deps, async (tx) => {
    const id = await tx.insertSource(spec, revision, at);
    for (const s of skills) {
      await tx.insertSkill({
        name: s.name,
        description: s.description,
        kind: "shared",
        sourceId: id,
        latestVersion: 0,
        orphaned: false,
      });
      await storeVersion(tx, s, revision, at);
    }
    return { id, spec, revision, fetchedAt: at } satisfies SourceRecord;
  });
  return ok({ source, skills: skills.map((s) => s.name).toSorted() });
}
