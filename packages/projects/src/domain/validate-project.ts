import type { Result } from "@livespec/contracts";
import { checkModel, isObject, isSegment, nonEmpty, checkEnum, type Obj } from "./fields.ts";
import { IssueCollector, type InvalidSettings } from "./issues.ts";
import { FORGE_KINDS, type NewProjectInput } from "./values.ts";

function checkRepo(c: IssueCollector, raw: unknown): NewProjectInput["repo"] | undefined {
  const repo: Obj = isObject(raw) ? raw : {};
  if (!isObject(raw)) c.at("repo", "must be an object");
  const forgeOk = checkEnum(c, "repo.forge", FORGE_KINDS, repo.forge);
  const hostOk = nonEmpty(repo.host);
  if (!hostOk) c.at("repo.host", "must be a non-empty string");
  const ownerOk = isSegment(repo.owner);
  if (!ownerOk) c.at("repo.owner", "must be a single safe path segment");
  const nameOk = isSegment(repo.name);
  if (!nameOk) c.at("repo.name", "must be a single safe path segment");
  if (!(forgeOk && hostOk && ownerOk && nameOk)) return undefined;
  return {
    forge: repo.forge as NewProjectInput["repo"]["forge"],
    host: repo.host as string,
    owner: repo.owner as string,
    name: repo.name as string,
  };
}

export function validateNewProject(input: unknown): Result<NewProjectInput, InvalidSettings> {
  const c = new IssueCollector();
  const raw: Obj = isObject(input) ? input : {};
  const repo = checkRepo(c, raw.repo);
  if (!nonEmpty(raw.integrationBranch)) c.at("integrationBranch", "must be a non-empty string");
  if (!nonEmpty(raw.connection)) c.at("connection", "must be a non-empty string");
  const model = checkModel(c, "orchestratorModel", raw.orchestratorModel);
  return c.finish({
    repo,
    integrationBranch: raw.integrationBranch,
    connection: raw.connection,
    orchestratorModel: model,
  } as NewProjectInput);
}
