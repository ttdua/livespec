import type { ChangeRepository } from "@livespec/changes";
import {
  domainError,
  err,
  ok,
  type Async,
  type ChangeId,
  type DomainError,
  type ForgeErrorCode,
  type GitAuth,
  type GitPort,
  type ProjectId,
  type Result,
  type WorktreeInfo,
} from "@livespec/contracts";
import type { ForgeConnections, TokenSource } from "@livespec/forge";
import type { Project, ProjectRepository } from "@livespec/projects";
import {
  changeBranch,
  changePath,
  type ChangeRef,
  type RepoWorkspace,
  type SpecsExport,
} from "@livespec/repo-git";
import type { ShipRepo } from "@livespec/shipping";
import { connectionServes } from "#lib/features/projects/server/connection-serves.ts";
import { changeRef } from "./main-session-request.ts";

/** The git credentials of a project, read again at each call; never `not-found`. */
export type ProjectCredentials = (project: Project) => Async<GitAuth, ForgeErrorCode>;

/** Credentials from the project's connection and the token source. */
export function projectCredentialsOf(deps: {
  connections: Pick<ForgeConnections, "get">;
  tokens: Pick<TokenSource, "token">;
}): ProjectCredentials {
  return async (project) => {
    const found = await deps.connections.get(project.settings.value.connection);
    if (!found.ok || !connectionServes(project.repo, found.value)) {
      return err(domainError("unavailable", "the project's connection is not connected"));
    }
    const connection = found.value;
    const token = await deps.tokens.token(connection);
    if (token.ok) return ok({ username: connection.user, token: token.value });
    return token.error.code === "not-found"
      ? err(domainError("unauthorized", "the project's account has no login"))
      : token;
  };
}

export type ShipRepoDeps = Readonly<{
  changes: Pick<ChangeRepository, "get">;
  projects: Pick<ProjectRepository, "findById">;
  /** Names of the change's units, dropped ones included. */
  unitNames: (id: ChangeId) => Promise<readonly string[]>;
  credentials: ProjectCredentials;
  workspace: Pick<
    RepoWorkspace,
    "resolveCommit" | "fetchMain" | "fastForwardMain" | "removeChange" | "removeUnit"
  >;
  specsExport: Pick<SpecsExport, "exportAndPush">;
  git: Pick<
    GitPort,
    "status" | "readCommit" | "changedPaths" | "isAncestor" | "containsWork" | "listWorktrees"
  >;
}>;

/** A change's branch and worktree, with the project whose main clone holds them. */
type Located = Readonly<{
  changeId: ChangeId;
  projectId: ProjectId;
  project: Project;
  ref: ChangeRef;
  branch: string;
}>;

const isNotFound = (r: Result<unknown, DomainError<string>>): boolean =>
  !r.ok && r.error.code === "not-found";

async function locate(deps: ShipRepoDeps, changeId: ChangeId): Async<Located, "not-found"> {
  const change = await deps.changes.get(changeId);
  const project = change === undefined ? undefined : await deps.projects.findById(change.projectId);
  if (change === undefined || project === undefined) {
    return err(domainError("not-found", "the change or its project does not exist"));
  }
  const ref = changeRef(project, change);
  return ok({
    changeId,
    projectId: project.id,
    project,
    ref,
    branch: changeBranch(ref.change),
  });
}

/** `branch` as a revision that a tag or another ref of the same short name cannot take over. */
const branchRef = (branch: string): string => `refs/heads/${branch}`;

const EXPORTED_PREFIX = "specs/";

/** Whether the commit, already known to have the export message, changes only exported specs. */
async function changesOnlySpecs(
  { git }: ShipRepoDeps,
  dir: string,
  sha: string,
): Async<boolean, string> {
  const paths = await git.changedPaths(dir, sha);
  return paths.ok ? ok(paths.value.every((path) => path.startsWith(EXPORTED_PREFIX))) : paths;
}

/** Walks the first parents of the branch down to `since`; a history without it counts as other. */
async function hasOtherCommits(
  deps: ShipRepoDeps,
  { project, ref, branch }: Located,
  since: string,
): Async<boolean, string> {
  const exported = `docs(specs): export ${ref.change}`;
  let next: string | undefined = branchRef(branch);
  while (next !== undefined) {
    const read = await deps.git.readCommit(project.clonePath, next);
    if (!read.ok) return read;
    const { sha, message, parents } = read.value;
    if (sha === since) return ok(false);
    if (message !== exported || parents.length !== 1) return ok(true);
    const specsOnly = await changesOnlySpecs(deps, project.clonePath, sha);
    if (!specsOnly.ok) return specsOnly;
    if (!specsOnly.value) return ok(true);
    next = parents[0];
  }
  return ok(true);
}

/** Fetches the main clone, dirty or not, then asks git what the merge commit holds. */
async function holdsWork(
  deps: ShipRepoDeps,
  { project, ref }: Located,
  mergeSha: string,
  head: string,
): Async<boolean, string> {
  const auth = await deps.credentials(project);
  if (!auth.ok) return auth;
  const fetched = await deps.workspace.fetchMain(ref, { auth: auth.value });
  if (!fetched.ok) {
    return isNotFound(fetched) ? err(domainError("failed", fetched.error.message)) : fetched;
  }
  return deps.git.containsWork(project.clonePath, mergeSha, head);
}

async function exportAndPush(deps: ShipRepoDeps, at: Located): Async<void, string> {
  const auth = await deps.credentials(at.project);
  if (!auth.ok) return auth;
  const { projectId, changeId, ref: repo } = at;
  const target = { projectId, changeId, repo };
  const pushed = await deps.specsExport.exportAndPush(target, { auth: auth.value });
  return pushed.ok ? ok(undefined) : pushed;
}

async function updateMain(
  deps: ShipRepoDeps,
  { project, ref }: Located,
  sha: string,
): Async<{ contains: boolean }, string> {
  const auth = await deps.credentials(project);
  if (!auth.ok) return auth;
  const branch = project.integrationBranch;
  const moved = await deps.workspace.fastForwardMain(ref, { branch, auth: auth.value });
  if (!moved.ok) return moved;
  const contains = await deps.git.isAncestor(project.clonePath, sha, branchRef(branch));
  if (contains.ok) return ok({ contains: contains.value });
  return isNotFound(contains) ? ok({ contains: false }) : contains;
}

type UnitBranch = Readonly<{ unit: string; head: string }>;

/** The unit branches of the change that exist: those of its worktrees and of its stored units. */
async function unitBranches(
  deps: ShipRepoDeps,
  { changeId, ref, branch }: Located,
  worktrees: readonly WorktreeInfo[],
): Async<readonly UnitBranch[], string> {
  const prefix = `${branch}--`;
  const names = new Set(await deps.unitNames(changeId));
  for (const w of worktrees) {
    if (w.branch?.startsWith(prefix) === true) names.add(w.branch.slice(prefix.length));
  }
  const found: UnitBranch[] = [];
  for (const unit of names) {
    const head = await deps.workspace.resolveCommit(ref, branchRef(`${prefix}${unit}`));
    if (head.ok) found.push({ unit, head: head.value });
    else if (!isNotFound(head)) return head;
  }
  return ok(found);
}

const WORKTREES = "/.worktrees/";

/**
 * Whether a worktree of the change is not as the application opened it: one of its branches is
 * checked out elsewhere, or one of its folders has another branch or a detached HEAD.
 */
function hasForeignWorktree(change: string, worktrees: readonly WorktreeInfo[]): boolean {
  const isOwn = (name: string) => name === change || name.startsWith(`${change}--`);
  return worktrees.some(({ branch, path }) => {
    const at = path.lastIndexOf(WORKTREES);
    const folder = at === -1 ? "" : path.slice(at + WORKTREES.length);
    const checkedOut =
      branch?.startsWith("livespec/") === true ? branch.slice("livespec/".length) : "";
    return (isOwn(folder) || isOwn(checkedOut)) && folder !== checkedOut;
  });
}

/** Whether every commit of the change and its unit branches is in `mergedHead`. */
async function isAllMerged(
  deps: ShipRepoDeps,
  { project, ref, branch }: Located,
  units: readonly UnitBranch[],
  mergedHead: string,
): Async<boolean, string> {
  const head = await deps.workspace.resolveCommit(ref, branchRef(branch));
  if (!head.ok && !isNotFound(head)) return head;
  if (head.ok && head.value !== mergedHead) return ok(false);
  for (const unit of units) {
    const merged = await deps.git.isAncestor(project.clonePath, unit.head, mergedHead);
    if (!merged.ok && !isNotFound(merged)) return merged;
    if (!merged.ok || !merged.value) return ok(false);
  }
  return ok(true);
}

/**
 * What a refused removal of the worktrees means: `kept` when they are dirty. A status that timed out
 * says nothing about them, so the removal is `failed` then and can be repeated.
 */
function refusedRemoval(refusal: DomainError<string>): Result<"kept", DomainError<string>> {
  const { code, message, details } = refusal;
  if (code !== "dirty") return err(refusal);
  return details?.["timedOut"] === true ? err(domainError("failed", message, details)) : ok("kept");
}

async function removeMerged(
  deps: ShipRepoDeps,
  at: Located,
  mergedHead: string,
): Async<"removed" | "kept", string> {
  const worktrees = await deps.git.listWorktrees(at.project.clonePath);
  if (!worktrees.ok) return worktrees;
  if (hasForeignWorktree(at.ref.change, worktrees.value)) return ok("kept");
  const units = await unitBranches(deps, at, worktrees.value);
  if (!units.ok) return units;
  const merged = await isAllMerged(deps, at, units.value, mergedHead);
  if (!merged.ok) return merged;
  if (!merged.value) return ok("kept");
  const removed = await deps.workspace.removeChange(at.ref);
  if (!removed.ok) return refusedRemoval(removed.error);
  for (const { unit } of units.value) {
    const left = await deps.workspace.removeUnit({ ...at.ref, unit });
    if (!left.ok) return left;
  }
  return ok("removed");
}

/** `kept` also when git cannot read the main clone: only a removed project is `not-found`. */
async function removeLocal(
  deps: ShipRepoDeps,
  at: Located,
  mergedHead: string,
): Async<"removed" | "kept", string> {
  const removed = await removeMerged(deps, at, mergedHead);
  return isNotFound(removed) ? ok("kept") : removed;
}

/** The change branch, its worktrees and the main clone behind the shipping port. */
export function shipRepoOf(deps: ShipRepoDeps): ShipRepo {
  const at = async <T>(id: ChangeId, work: (l: Located) => Async<T, string>): Async<T, string> => {
    const located = await locate(deps, id);
    return located.ok ? work(located.value) : located;
  };
  return {
    head: (id) => at(id, ({ ref, branch }) => deps.workspace.resolveCommit(ref, branchRef(branch))),
    clean: (id) =>
      at(id, async ({ ref }) => {
        const status = await deps.git.status(changePath(ref));
        return status.ok ? ok(status.value.clean) : status;
      }),
    hasOtherCommits: (id, since) => at(id, (l) => hasOtherCommits(deps, l, since)),
    holdsWork: async (id, mergeSha, head) => {
      const located = await locate(deps, id);
      return located.ok
        ? holdsWork(deps, located.value, mergeSha, head)
        : err(domainError("change-not-found", located.error.message));
    },
    exportAndPush: (id) => at(id, (l) => exportAndPush(deps, l)),
    updateMain: (id, sha) => at(id, (l) => updateMain(deps, l, sha)),
    removeLocal: (id, mergedHead) => at(id, (l) => removeLocal(deps, l, mergedHead)),
  };
}
