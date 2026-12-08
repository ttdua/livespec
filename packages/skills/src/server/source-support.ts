import type { DomainError } from "@livespec/contracts";
import type { ParsedSkill, Snapshot, SourceSpec } from "../domain/values.ts";
import type { SkillsRepository } from "../store/index.ts";
import type { SkillLibraryDeps, SkillsUnit } from "./deps.ts";
import { reposFor } from "./deps.ts";
import { transact } from "@livespec/store";
import type { OutboxTables } from "@livespec/store";
import type { SkillsTables } from "../store/index.ts";

/** The snapshot's own revision, else the hash of the sorted skill hashes. */
export function sourceRevision(
  deps: SkillLibraryDeps,
  snapshot: Snapshot,
  skills: readonly ParsedSkill[],
): string {
  if (snapshot.revision !== null) return snapshot.revision;
  const joined = skills
    .map((s) => s.contentHash)
    .sort()
    .join("\n");
  return deps.codec.sha256(new TextEncoder().encode(joined));
}

export function logSourceFailure(
  deps: SkillLibraryDeps,
  spec: SourceSpec,
  error: DomainError<string>,
): void {
  deps.logger.warn("skill source import failed", {
    "source.kind": spec.kind,
    "error.code": error.code,
  });
}

/** One write unit over the skills repository. */
export async function inUnit<T>(
  deps: SkillLibraryDeps,
  work: (repo: SkillsRepository, uow: SkillsUnit) => Promise<T>,
): Promise<T> {
  const r = await transact<OutboxTables & SkillsTables, never, T>(deps.db, deps.clock, (uow) =>
    work(reposFor(uow), uow),
  );
  return r.value;
}

/** Stores a skill's files once under its hash and appends the version. */
export async function storeVersion(
  repo: SkillsRepository,
  skill: ParsedSkill,
  revision: string,
  at: Date,
): Promise<void> {
  await repo.putFiles(skill.contentHash, skill.files);
  await repo.addVersion(skill.name, { contentHash: skill.contentHash, revision, at });
}
