import { err, isRecord, ok, type Result } from "@livespec/contracts";
import { checkModel, isSegment, nonEmpty, checkEnum, type Obj } from "./fields.ts";
import { IssueCollector, invalidSettings, type InvalidSettings } from "./issues.ts";
import { FORGE_KINDS, type NewProjectInput } from "./values.ts";

function checkRepo(c: IssueCollector, raw: unknown): NewProjectInput["repo"] | undefined {
  const repo: Obj = isRecord(raw) ? raw : {};
  if (!isRecord(raw)) c.at("repo", "must be an object");
  const { forge, host, owner, name } = repo;
  const forgeOk = checkEnum(c, "repo.forge", FORGE_KINDS, forge);
  if (!nonEmpty(host)) c.at("repo.host", "must be a non-empty string");
  if (!isSegment(owner)) c.at("repo.owner", "must be a single safe path segment");
  if (!isSegment(name)) c.at("repo.name", "must be a single safe path segment");
  return forgeOk && nonEmpty(host) && isSegment(owner) && isSegment(name)
    ? { forge, host, owner, name }
    : undefined;
}

export function validateNewProject(input: unknown): Result<NewProjectInput, InvalidSettings> {
  const c = new IssueCollector();
  const raw: Obj = isRecord(input) ? input : {};
  const repo = checkRepo(c, raw.repo);
  const { integrationBranch, connection } = raw;
  if (!nonEmpty(integrationBranch)) c.at("integrationBranch", "must be a non-empty string");
  if (!nonEmpty(connection)) c.at("connection", "must be a non-empty string");
  const model = checkModel(c, "orchestratorModel", raw.orchestratorModel);
  if (
    c.issues.length > 0 ||
    repo === undefined ||
    model === undefined ||
    !nonEmpty(integrationBranch) ||
    !nonEmpty(connection)
  ) {
    return err(invalidSettings(c.issues));
  }
  return ok({ repo, integrationBranch, connection, orchestratorModel: model });
}
