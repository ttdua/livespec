import { mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { domainError, err, ok, type Async } from "@livespec/contracts";
import { GitExec, type ExecConfig } from "../git-cli/exec.ts";
import { errnoCode } from "../git-cli/fs-errors.ts";
import { PUSH_GUARD } from "../push-guard.ts";
import { repositoryRoot } from "../git-cli/repo.ts";
import { systemCopyFiles, type CopyFiles } from "./copy-files.ts";
import { discardPartial } from "./discard-partial.ts";
import { commandFailed, stepFailureMessage } from "./step-failure.ts";
import { dropSubmoduleGit } from "./submodules.ts";

/** `moved`: `HEAD` of the checkout changed during every try; `failed`: any other error. */
export type CheckoutCopyErrorCode = "failed" | "moved";

type Copied<T> = Async<T, CheckoutCopyErrorCode>;

export type CheckoutCopier = {
  /**
   * Copies the checkout at `from` to the new folder `to`, with its own complete git state.
   * `to` appears only when the copy is complete. Error messages name the step and, when known, the
   * errno code, exit code or timeout; they hold no path.
   */
  copy(from: string, to: string): Copied<void>;
};

export type CheckoutCopierOptions = {
  readonly exec?: ExecConfig;
  readonly copyFiles?: CopyFiles;
};

/** `ref` is null when detached, `sha` is null on a branch without commits. */
type Head = { readonly ref: string | null; readonly sha: string | null };
type Source = { readonly root: string; readonly commonDir: string; readonly head: Head };
type Step = "read head" | "copy files" | "copy git data" | "place copy" | "remove partial copy";

const COPY_TIMEOUT_MS = 600_000;
const MAX_TRIES = 3;
const NOT_COPIED: ReadonlySet<string> = new Set([".git", ".worktrees"]);
const ORIGIN_HEAD = "refs/remotes/origin/HEAD";
/** Git options of a mirror clone that shares no file with its source and names it `origin`. */
const INDEPENDENT_MIRROR_CLONE = [
  "-c",
  "clone.defaultRemoteName=origin",
  "clone",
  "--mirror",
  "--no-hardlinks",
];

/** Runs one step; whatever it throws becomes an error that names the step and a safe cause. */
async function step<T>(name: Step, run: () => Promise<T>): Copied<T> {
  try {
    return ok(await run());
  } catch (error) {
    return err(domainError("failed", stepFailureMessage(name, error)));
  }
}

async function readIfPresent(path: string): Promise<Uint8Array | null> {
  try {
    return await readFile(path);
  } catch (error) {
    if (errnoCode(error) === "ENOENT") return null;
    throw error;
  }
}

/** Git commands for use inside a `step`: a failure throws. */
class StepGit {
  readonly #exec: GitExec;

  constructor(config: ExecConfig = {}) {
    this.#exec = new GitExec({ localTimeoutMs: COPY_TIMEOUT_MS, ...config });
  }

  async root(dir: string): Promise<string> {
    const root = await repositoryRoot(this.#exec, dir);
    if (!root.ok) throw new Error(root.error.message);
    return root.value;
  }

  async run(cwd: string, ...args: string[]): Promise<string> {
    const result = await this.#raw(cwd, args);
    if (result.code !== 0) throw commandFailed(result.code);
    return result.stdout.replace(/\n$/, "");
  }

  /** Like `run`, for commands that exit with 1 when there is no such value. */
  async find(cwd: string, ...args: string[]): Promise<string | null> {
    const result = await this.#raw(cwd, args);
    if (result.code === 1) return null;
    if (result.code !== 0) throw commandFailed(result.code);
    return result.stdout.replace(/\n$/, "");
  }

  async #raw(cwd: string, args: readonly string[]) {
    const result = await this.#exec.raw(args, { cwd });
    if (result.ok) return result.value;
    if (result.error.details?.["timedOut"] === true) throw commandFailed(null, true);
    throw new Error(result.error.message);
  }
}

async function readHead(git: StepGit, root: string): Promise<Head> {
  const ref = await git.find(root, "symbolic-ref", "-q", "HEAD");
  const sha = await git.find(root, "rev-parse", "-q", "--verify", "HEAD");
  if (ref === null && sha === null) throw new Error("HEAD names no branch and no commit");
  return { ref, sha };
}

async function readSource(git: StepGit, from: string): Promise<Source> {
  const root = await git.root(from);
  const commonDir = resolve(root, await git.run(root, "rev-parse", "--git-common-dir"));
  return { root, commonDir, head: await readHead(git, root) };
}

/** Config of the copy: an ordinary repository with the source's `origin` and branch upstream. */
async function configure(git: StepGit, source: Source, to: string): Promise<void> {
  const copyValue = async (key: string): Promise<void> => {
    const value = await git.find(source.root, "config", "--local", "--get", key);
    if (value !== null) await git.run(to, "config", key, value);
  };
  await git.run(to, "config", "core.bare", "false");
  await git.run(to, "config", "--unset", "remote.origin.mirror");
  const forgetCloneSource = () => git.run(to, "config", "--unset", "remote.origin.url");
  await forgetCloneSource();
  await copyValue("remote.origin.url");
  await git.run(to, "config", "remote.origin.pushurl", PUSH_GUARD);
  await git.run(to, "config", "remote.origin.fetch", "+refs/heads/*:refs/remotes/origin/*");
  if (source.head.ref === null) return;
  const branch = source.head.ref.replace(/^refs\/heads\//, "");
  await copyValue(`branch.${branch}.remote`);
  await copyValue(`branch.${branch}.merge`);
}

async function pointHeads(git: StepGit, source: Source, to: string): Promise<void> {
  const { ref, sha } = source.head;
  if (ref !== null) await git.run(to, "symbolic-ref", "HEAD", ref);
  else if (sha !== null) await git.run(to, "update-ref", "--no-deref", "HEAD", sha);
  await restoreSymbolicOriginHead(git, source, to);
}

async function restoreSymbolicOriginHead(git: StepGit, source: Source, to: string): Promise<void> {
  const originHead = await git.find(source.root, "symbolic-ref", "-q", ORIGIN_HEAD);
  if (originHead !== null) await git.run(to, "symbolic-ref", ORIGIN_HEAD, originHead);
}

async function copyGitData(git: StepGit, source: Source, to: string): Promise<void> {
  const gitDir = join(to, ".git");
  const indexPath = await git.run(source.root, "rev-parse", "--git-path", "index");
  const indexBeforeClone = await readIfPresent(resolve(source.root, indexPath));
  await git.run(source.root, ...INDEPENDENT_MIRROR_CLONE, "--", source.commonDir, gitDir);
  await configure(git, source, to);
  await pointHeads(git, source, to);
  if (indexBeforeClone !== null) await writeFile(join(gitDir, "index"), indexBeforeClone);
  const excludes = await readIfPresent(join(source.commonDir, "info/exclude"));
  if (excludes === null) return;
  await mkdir(join(gitDir, "info"), { recursive: true });
  await writeFile(join(gitDir, "info/exclude"), excludes);
}

async function copyCheckoutFiles(copyFiles: CopyFiles, from: string, to: string): Promise<void> {
  await discardPartial(to);
  await mkdir(to, { recursive: true });
  const names = (await readdir(from)).filter((name) => !NOT_COPIED.has(name));
  const copied = await copyFiles(from, to, names);
  if (!copied.ok) throw commandFailed(copied.exitCode, copied.timedOut);
}

type Tools = { readonly git: StepGit; readonly copyFiles: CopyFiles };

/** One try at building `partial`. */
async function build(tools: Tools, source: Source, partial: string): Copied<void> {
  const files = await step("copy files", () =>
    copyCheckoutFiles(tools.copyFiles, source.root, partial),
  );
  if (!files.ok) return files;
  return step("copy git data", async () => {
    await copyGitData(tools.git, source, partial);
    await dropSubmoduleGit(tools.git, partial);
  });
}

const hasMoved = (before: Head, after: Head) =>
  after.ref !== before.ref || after.sha !== before.sha;

/** Builds `partial` until `HEAD` of the checkout was the same before and after a try. */
async function buildSettled(tools: Tools, from: string, partial: string): Copied<void> {
  for (let tries = 0; tries < MAX_TRIES; tries += 1) {
    const source = await step("read head", () => readSource(tools.git, from));
    if (!source.ok) return source;
    const built = await build(tools, source.value, partial);
    const after = await step("read head", () => readHead(tools.git, source.value.root));
    if (after.ok && hasMoved(source.value.head, after.value)) continue;
    return built.ok && !after.ok ? after : built;
  }
  return err(domainError("moved", `read head: HEAD changed during each of ${MAX_TRIES} tries`));
}

export function createCheckoutCopier(options: CheckoutCopierOptions = {}): CheckoutCopier {
  const tools: Tools = {
    git: new StepGit(options.exec),
    copyFiles: options.copyFiles ?? systemCopyFiles,
  };
  return {
    async copy(from, to) {
      const partial = `${to}.partial`;
      const built = await buildSettled(tools, from, partial);
      const placed = built.ok ? await step("place copy", () => rename(partial, to)) : built;
      if (placed.ok) return placed;
      const removed = await step("remove partial copy", () => discardPartial(partial));
      if (removed.ok) return placed;
      const { code, message } = placed.error;
      return err(domainError(code, `${message}; ${removed.error.message}`));
    },
  };
}
