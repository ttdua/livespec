import { err, ok, type ForgeErrorCode, type Result } from "@livespec/contracts";
import type { AccountRef, ForgeConnections } from "@livespec/forge";
import type { OrchestratorModel } from "@livespec/model-pools";
import type { Project, ProjectService } from "@livespec/projects";
import type { CloneJobs } from "./clone-jobs.ts";
import { permissionState } from "./permission-state.ts";
import type { RepositorySearch } from "./repository-search.ts";

export type AddProjectInput = {
  readonly connection: AccountRef;
  /** `owner/name`. */
  readonly repository: string;
  /** The orchestrator model id. */
  readonly model: string;
};

export type AddProjectIssue = {
  readonly path: "connection" | "repository" | "model";
  readonly message: string;
};

export type AddProjectFailure = { readonly issues: readonly AddProjectIssue[] };

export type AddProjectDeps = {
  connections: Pick<ForgeConnections, "get">;
  search: Pick<RepositorySearch, "find">;
  pools: { listOrchestrator(): Promise<readonly OrchestratorModel[]> };
  projects: Pick<ProjectService, "add">;
  jobs: Pick<CloneJobs, "start">;
};

type Added = Result<Project, AddProjectFailure>;

const fail = (path: AddProjectIssue["path"], message: string): Added =>
  err({ issues: [{ path, message }] });

const SETTINGS_PATHS: Readonly<Record<string, AddProjectIssue["path"]>> = {
  orchestratorModel: "model",
  connection: "connection",
};

function settingsPath(path: string): AddProjectIssue["path"] {
  return SETTINGS_PATHS[path.split(".")[0] ?? ""] ?? "repository";
}

const NOT_IN_POOL = "This model is not in the orchestrator pool.";

const forgeMessage = (code: ForgeErrorCode) => `The forge refused the request: ${code}`;

/**
 * Adds the project, then starts its clone job. The form never sends a branch: it comes from the
 * connection's repository listing, and a repository that listing does not hold is refused.
 */
export async function addProject(deps: AddProjectDeps, input: AddProjectInput): Promise<Added> {
  const [owner, name, ...rest] = input.repository.split("/");
  if (owner === undefined || owner === "" || name === undefined || name === "" || rest.length > 0)
    return fail("repository", "Use the form owner/name.");
  const connection = await deps.connections.get(input.connection);
  if (!connection.ok) return fail("connection", forgeMessage(connection.error.code));
  const models = await deps.pools.listOrchestrator();
  const model = models.find((m) => m.ref.modelId === input.model);
  if (model === undefined) return fail("model", NOT_IN_POOL);
  const listed = await deps.search.find(input.connection, { owner, name });
  if (!listed.ok) return fail("repository", forgeMessage(listed.error.code));
  if (listed.value === undefined) {
    return fail("repository", "This connection cannot reach that repository.");
  }
  const permission = permissionState(listed.value);
  if (!permission.selectable) {
    return fail("repository", `Missing ${permission.missing.join(" and ")} access.`);
  }
  const { host } = connection.value;
  const added = await deps.projects.add({
    repo: { forge: connection.value.forge, host, owner, name },
    integrationBranch: listed.value.defaultBranch,
    connection: input.connection,
    orchestratorModel: model.ref,
  });
  if (!added.ok) {
    const issues = added.error.details?.issues;
    if (added.error.code === "invalid-settings" && Array.isArray(issues)) {
      return err({
        issues: issues.map((i: { path: string; message: string }) => ({
          path: settingsPath(i.path),
          message: i.message,
        })),
      });
    }
    if (added.error.code === "model-not-in-pool") return fail("model", NOT_IN_POOL);
    return fail("repository", added.error.message);
  }
  deps.jobs.start(added.value, connection.value);
  return ok(added.value);
}
