import {
  domainError,
  err,
  type CloneOptions,
  type GitAuth,
  type GitErrorCode,
  type GitPort,
  type Trailer,
  type WorkingFile,
} from "@livespec/contracts";
import { InMemoryGit } from "@livespec/contracts/fakes";
import { GIT_ERROR_CODES } from "../schemas/codes.ts";

export type CloneBehaviour =
  | "succeed"
  | "existing"
  | `fail:${GitErrorCode}`
  | `pause-at:${number}`
  | `hold-at:${number}:${number}`;

/** Narrows a behaviour the seed schema accepted; anything else is a programming error. */
export function parseBehaviour(text: string): CloneBehaviour {
  if (text === "succeed" || text === "existing") return text;
  if (text.startsWith("pause-at:")) return `pause-at:${Number(text.slice("pause-at:".length))}`;
  const hold = /^hold-at:(\d+):(\d+)$/.exec(text);
  if (hold) return `hold-at:${Number(hold[1])}:${Number(hold[2])}`;
  const code = GIT_ERROR_CODES.find((c) => `fail:${c}` === text);
  if (code === undefined) throw new Error(`unknown clone behaviour ${text}`);
  return `fail:${code}`;
}

export interface GitFixture {
  /** Delegates to the current inner fake, which `reset` swaps; the composed app keeps this instance. */
  readonly git: GitPort;
  /** `then` applies to every clone after the first one. */
  setBehaviour(behaviour: CloneBehaviour, then?: CloneBehaviour): void;
  /** Registers a remote for `url`, so `existing` can find its clone URL and clones find a remote. */
  know(url: string): void;
  /** Lets every paused clone run to completion. */
  release(): void;
  /** Releases paused clones, drops every clone and remote, and goes back to `succeed`. */
  reset(): void;
}

const isAborted = (opts?: CloneOptions): boolean => opts?.signal?.aborted === true;

const cancelled = () => err(domainError("failed", "clone cancelled", { cancelled: true }));

/** `https://host/owner/name.git` → `owner/name`; anything else → undefined. */
function repositoryOf(url: string): string | undefined {
  return /\/([^/]+\/[^/]+?)(?:\.git)?\/?$/.exec(url)?.[1];
}

/** `/root/owner/name` → `owner/name`. */
function suffixOf(dir: string): string | undefined {
  return /\/([^/]+\/[^/]+)\/?$/.exec(dir)?.[1];
}

const failCodeOf = (behaviour: string): GitErrorCode => {
  const code = GIT_ERROR_CODES.find((c) => `fail:${c}` === behaviour);
  if (code === undefined) throw new Error(`unknown clone behaviour ${behaviour}`);
  return code;
};

type Behaviours = {
  behaviour: CloneBehaviour;
  /** What clones after the first one do. */
  later: CloneBehaviour | undefined;
  inner: InMemoryGit;
  readonly urls: Set<string>;
  readonly paused: Set<() => void>;
};

/** `pause-at:<n>` waits for a release; `hold-at:<n>:<ms>` also lets go by itself after `<ms>`. */
function pauseAt(spec: string, opts: CloneOptions | undefined, s: Behaviours): Promise<void> {
  const [percent = "0", holdMs] = spec.split(":");
  opts?.onProgress?.({ phase: "receiving", percent: Number(percent) });
  return new Promise((resolve) => {
    const timer = holdMs === undefined ? undefined : setTimeout(() => proceed(), Number(holdMs));
    const proceed = () => {
      clearTimeout(timer);
      s.paused.delete(proceed);
      opts?.signal?.removeEventListener("abort", proceed);
      resolve();
    };
    s.paused.add(proceed);
    opts?.signal?.addEventListener("abort", proceed, { once: true });
  });
}

class FixtureGit implements GitPort {
  readonly #s: Behaviours;
  constructor(s: Behaviours) {
    this.#s = s;
  }

  async clone(url: string, dir: string, auth?: GitAuth, opts?: CloneOptions) {
    const s = this.#s;
    const { behaviour, inner } = s;
    if (s.later !== undefined) {
      s.behaviour = s.later;
      s.later = undefined;
    }
    if (behaviour.startsWith("fail:")) {
      const code = failCodeOf(behaviour);
      return err(domainError(code, `fixture clone failed: ${code}`));
    }
    this.know(url);
    if (behaviour.startsWith("pause-at:") || behaviour.startsWith("hold-at:")) {
      if (isAborted(opts)) return cancelled();
      await pauseAt(behaviour.slice(behaviour.indexOf(":") + 1), opts, s);
      if (isAborted(opts)) return cancelled();
    }
    // `inner` was read before any pause: a clone released by a reset lands in the discarded git.
    return inner.clone(url, dir, undefined, opts);
  }

  know(url: string): void {
    if (this.#s.urls.has(url)) return;
    this.#s.urls.add(url);
    this.#s.inner.createRemote(url, { "README.md": "# fixture\n" });
  }

  /** With `existing`, the first look at a known repository's directory finds its clone already there. */
  async status(dir: string) {
    const s = this.#s;
    if (s.behaviour === "existing") await this.#preCreate(dir);
    return s.inner.status(dir);
  }

  async #preCreate(dir: string): Promise<void> {
    const s = this.#s;
    if ((await s.inner.status(dir)).ok) return;
    const wanted = suffixOf(dir);
    const url = [...s.urls].find((u) => repositoryOf(u) === wanted);
    if (url !== undefined) await s.inner.clone(url, dir);
  }

  getConfig = (repoDir: string, key: string) => this.#s.inner.getConfig(repoDir, key);
  setConfig = (repoDir: string, key: string, value: string) =>
    this.#s.inner.setConfig(repoDir, key, value);
  addExcludes = (repoDir: string, patterns: readonly string[]) =>
    this.#s.inner.addExcludes(repoDir, patterns);
  fetch = (repoDir: string, auth?: GitAuth) => this.#s.inner.fetch(repoDir, auth);
  addWorktree = (
    repoDir: string,
    opts: { readonly path: string; readonly branch: string; readonly from: string },
  ) => this.#s.inner.addWorktree(repoDir, opts);
  listWorktrees = (repoDir: string) => this.#s.inner.listWorktrees(repoDir);
  removeWorktree = (repoDir: string, path: string, opts?: { readonly force?: boolean }) =>
    this.#s.inner.removeWorktree(repoDir, path, opts);
  deleteBranch = (repoDir: string, branch: string) => this.#s.inner.deleteBranch(repoDir, branch);
  commitAll = (
    dir: string,
    opts: { readonly message: string; readonly trailers?: readonly Trailer[] },
  ) => this.#s.inner.commitAll(dir, opts);
  readCommit = (dir: string, ref: string) => this.#s.inner.readCommit(dir, ref);
  resolveRef = (dir: string, ref: string) => this.#s.inner.resolveRef(dir, ref);
  isAncestor = (dir: string, ancestor: string, descendant: string) =>
    this.#s.inner.isAncestor(dir, ancestor, descendant);
  merge = (dir: string, ref: string, opts: { readonly message: string }) =>
    this.#s.inner.merge(dir, ref, opts);
  fastForward = (dir: string, ref: string) => this.#s.inner.fastForward(dir, ref);
  push = (
    dir: string,
    opts: { readonly url: string; readonly branch: string; readonly auth?: GitAuth },
  ) => this.#s.inner.push(dir, opts);
  listFiles = (dir: string, prefix: string) => this.#s.inner.listFiles(dir, prefix);
  writeFiles = (dir: string, files: readonly WorkingFile[]) => this.#s.inner.writeFiles(dir, files);
  removeFiles = (dir: string, paths: readonly string[]) => this.#s.inner.removeFiles(dir, paths);
}

export function createGitFixture(): GitFixture {
  const s: Behaviours = {
    behaviour: "succeed",
    later: undefined,
    inner: new InMemoryGit(),
    urls: new Set(),
    paused: new Set(),
  };
  const git = new FixtureGit(s);
  const release = () => {
    // A resumed clone removes itself from the set; deleting during iteration is safe.
    for (const proceed of s.paused) proceed();
  };
  return {
    git,
    setBehaviour(behaviour, then) {
      s.behaviour = behaviour;
      s.later = then;
    },
    know: (url) => git.know(url),
    release,
    reset() {
      release();
      s.behaviour = "succeed";
      s.later = undefined;
      s.inner = new InMemoryGit();
      s.urls.clear();
    },
  };
}
