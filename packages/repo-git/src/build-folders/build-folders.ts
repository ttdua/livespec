import { realpath } from "node:fs/promises";
import { join, sep } from "node:path";
import { GitExec, type ExecConfig } from "../git-cli/exec.ts";
import { projectHooksPath } from "../git-cli/project-hooks.ts";
import { candidateFolders } from "./candidates.ts";
import { ensureFolderWithin, folderObstacle, holdsGitData, linkTrail } from "./real-folders.ts";

export type RefusedFolder = {
  readonly folder: string;
  readonly reason:
    "not-ignored" | "tracked-files" | "link" | "not-a-folder" | "git-data" | "failed";
};

type Reason = RefusedFolder["reason"];

/** Why a folder stays closed; `hooks-folder` is told to callers as `git-data`. */
type Cause = Reason | "hooks-folder";

export type BuildFolders = {
  /**
   * The git-ignored folders of `worktree` a build may write to, `extra` (paths relative to the
   * worktree) included, creating the missing ones. `folders` are absolute and real, none inside
   * another. `refused` names the folders of `extra` that are not opened, in that order, then the
   * found folders that hold git data or could not be checked. Nothing is opened inside a folder
   * refused with `git-data` or `failed`. Never rejects.
   */
  open(
    worktree: string,
    extra: readonly string[],
  ): Promise<{
    readonly folders: readonly string[];
    readonly refused: readonly RefusedFolder[];
  }>;
};

type Checkout = {
  readonly exec: GitExec;
  readonly root: string;
  /** Every path the hooks folder of the clone is reached by. */
  readonly hooks: readonly string[];
};

type Verdict = { readonly folder: string; readonly cause: Cause | undefined };

const MAX_PARALLEL_CHECKS = 8;

/** Whether `path` is `folder` or lies in it, ignoring case and Unicode form. */
function isWithin(path: string, folder: string): boolean {
  const [inner, outer] = [path, folder].map((value) => value.normalize().toLowerCase());
  return `${inner}${sep}`.startsWith(`${outer}${sep}`);
}

/** Whether `path` lies below `folder`, compared like `isWithin`. */
function isInside(path: string, folder: string): boolean {
  return isWithin(path, folder) && !isWithin(folder, path);
}

function depth(folder: string): number {
  return folder.split("/").length;
}

function namesGitData(folder: string): boolean {
  return folder.toLowerCase().split("/").includes(".git");
}

function leavesCheckout(folder: string): boolean {
  return folder.split("/").some((name) => name === "" || name === "." || name === "..");
}

function hasControlCharacter(folder: string): boolean {
  return /\p{Cc}/u.test(folder);
}

async function gitRefusal(checkout: Checkout, folder: string): Promise<Reason | undefined> {
  const { exec, root } = checkout;
  const ignored = await exec.raw(["check-ignore", "--no-index", "-q", "--", `./${folder}/`], {
    cwd: root,
  });
  if (!ignored.ok) return "failed";
  if (ignored.value.code !== 0) return ignored.value.code === 1 ? "not-ignored" : "failed";
  const tracked = await exec.run(["ls-files", "-z", "--", `:(literal,icase)${folder}/`], {
    cwd: root,
  });
  if (!tracked.ok) return "failed";
  return tracked.value.stdout === "" ? undefined : "tracked-files";
}

/** Why `folder` must stay locked, decided before anything is created. */
async function refusal(checkout: Checkout, folder: string): Promise<Cause | undefined> {
  if (namesGitData(folder)) return "git-data";
  if (leavesCheckout(folder) || hasControlCharacter(folder)) return "failed";
  const obstacle = await folderObstacle(checkout.root, folder);
  if (obstacle !== undefined) return obstacle;
  const path = join(checkout.root, folder);
  const touchesHooks = checkout.hooks.some(
    (hooks) => isWithin(path, hooks) || isWithin(hooks, path),
  );
  if (touchesHooks) return "hooks-folder";
  return (
    (await gitRefusal(checkout, folder)) ?? ((await holdsGitData(path)) ? "git-data" : undefined)
  );
}

async function judge(checkout: Checkout, folder: string): Promise<Verdict> {
  try {
    return { folder, cause: await refusal(checkout, folder) };
  } catch {
    return { folder, cause: "failed" };
  }
}

async function judgeAll(
  checkout: Checkout,
  folders: readonly string[],
): Promise<readonly Verdict[]> {
  const verdicts: Verdict[] = [];
  for (let start = 0; start < folders.length; start += MAX_PARALLEL_CHECKS) {
    const batch = folders.slice(start, start + MAX_PARALLEL_CHECKS);
    verdicts.push(...(await Promise.all(batch.map((folder) => judge(checkout, folder)))));
  }
  return verdicts;
}

/** Whether the refusal of this folder also keeps every folder inside it closed. */
function closesContents({ folder, cause }: Verdict): boolean {
  if (cause !== "git-data" && cause !== "hooks-folder" && cause !== "failed") return false;
  return !namesGitData(folder) && !leavesCheckout(folder);
}

/** Creates an accepted folder; the answer is its path, or why it cannot be used after all. */
async function create(
  root: string,
  folder: string,
): Promise<{ readonly path: string } | { readonly cause: Cause }> {
  try {
    const path = await ensureFolderWithin(root, folder);
    if (path !== undefined) return { path };
    return { cause: (await folderObstacle(root, folder)) ?? "failed" };
  } catch {
    return { cause: "failed" };
  }
}

/** `closedBy` is the outer folder whose refusal keeps this one closed. */
type Created = { readonly path: string } | { readonly cause: Cause; readonly closedBy?: string };

/**
 * Creates the accepted folders, outer ones first. A folder inside one refused in a way that closes
 * its contents gets that cause instead. The answer is keyed by folder.
 */
async function createAccepted(
  root: string,
  verdicts: readonly Verdict[],
): Promise<ReadonlyMap<string, Created>> {
  const closing = verdicts.filter(closesContents);
  const results = new Map<string, Created>();
  for (const verdict of verdicts.toSorted((a, b) => depth(a.folder) - depth(b.folder))) {
    const result = await createUnlessClosed(root, verdict, closing);
    if ("cause" in result && closesContents({ ...verdict, cause: result.cause })) {
      closing.push({ ...verdict, cause: result.cause });
    }
    results.set(verdict.folder, result);
  }
  return results;
}

async function createUnlessClosed(
  root: string,
  { folder, cause }: Verdict,
  closing: readonly Verdict[],
): Promise<Created> {
  if (cause !== undefined) return { cause };
  const outer = closing.find((other) => isInside(folder, other.folder));
  if (outer?.cause !== undefined) return { cause: outer.cause, closedBy: outer.folder };
  return create(root, folder);
}

/** Whether a folder no setting names needs the user's attention to be opened. */
function needsAttention(result: Exclude<Created, { readonly path: string }>): boolean {
  if (result.closedBy !== undefined) return false;
  return result.cause === "git-data" || result.cause === "failed";
}

function outermost(paths: readonly string[]): readonly string[] {
  return paths.filter(
    (path) => !paths.some((other) => other !== path && path.startsWith(`${other}${sep}`)),
  );
}

async function inspect(exec: GitExec, worktree: string): Promise<Checkout> {
  const root = await realpath(worktree);
  const hooksPath = await projectHooksPath(exec, root);
  if (!hooksPath.ok) throw new Error(hooksPath.error.message);
  return { exec, root, hooks: await linkTrail(hooksPath.value) };
}

async function openFolders(
  exec: GitExec,
  worktree: string,
  extra: readonly string[],
): ReturnType<BuildFolders["open"]> {
  const checkout = await inspect(exec, worktree);
  const found = await candidateFolders(exec, checkout.root);
  const verdicts = await judgeAll(checkout, [...new Set([...extra, ...found])]);
  const results = await createAccepted(checkout.root, verdicts);
  const opened: string[] = [];
  const refused: RefusedFolder[] = [];
  for (const { folder } of verdicts) {
    const result = results.get(folder);
    if (result === undefined) continue;
    if ("path" in result) opened.push(result.path);
    else if (extra.includes(folder) || needsAttention(result)) {
      const reason = result.cause === "hooks-folder" ? "git-data" : result.cause;
      refused.push({ folder, reason });
    }
  }
  return { folders: outermost(opened), refused };
}

/** Finds build folders with the system `git`; `exec` configures how it runs. */
export function createBuildFolders(o: { readonly exec?: ExecConfig } = {}): BuildFolders {
  const exec = new GitExec(o.exec);
  return {
    async open(worktree, extra) {
      try {
        return await openFolders(exec, worktree, extra);
      } catch {
        const refused = extra.map((folder) => ({ folder, reason: "failed" as const }));
        return { folders: [], refused };
      }
    },
  };
}
