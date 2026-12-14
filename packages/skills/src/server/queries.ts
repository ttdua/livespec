import { domainError, err, ok, type Async, type SessionId } from "@livespec/contracts";
import type { DeliveryRecord, SkillRecord, SkillVersion, SourceRecord } from "../domain/values.ts";
import { readRepos, type SkillLibraryDeps } from "./deps.ts";

export const listSources = (deps: SkillLibraryDeps): Promise<readonly SourceRecord[]> =>
  readRepos(deps.db).listSources();

export const listSkills = (deps: SkillLibraryDeps): Promise<readonly SkillRecord[]> =>
  readRepos(deps.db).listSkills();

export async function listVersions(
  deps: SkillLibraryDeps,
  name: string,
): Async<readonly SkillVersion[], "skill-not-found"> {
  const repo = readRepos(deps.db);
  if ((await repo.findSkill(name)) === undefined) {
    return err(domainError("skill-not-found", `unknown skill ${name}`));
  }
  return ok(await repo.listVersions(name));
}

export const listAllVersions = (
  deps: SkillLibraryDeps,
): Promise<ReadonlyMap<string, readonly SkillVersion[]>> => readRepos(deps.db).allVersions();

export async function deliveryFor(
  deps: SkillLibraryDeps,
  sessionId: SessionId,
): Async<DeliveryRecord, "not-found"> {
  const record = await readRepos(deps.db).findDelivery(sessionId);
  if (record === undefined) return err(domainError("not-found", `no delivery for ${sessionId}`));
  return ok(record);
}
