import { chmod, lstat, mkdir, readdir, readFile, realpath, rm } from "node:fs/promises";
import { join } from "node:path";
import {
  domainError,
  err,
  ok,
  parseId,
  type Async,
  type Logger,
  type SessionConfinement,
  type SessionId,
  type SessionRole,
} from "@livespec/contracts";
import { errorCode, errorName } from "../error-name.ts";
import type { SessionRecord } from "../store/index.ts";
import { installationId, lockedPaths, realPaths, rootOf } from "./paths.ts";
import { removeTree } from "./remove-tree.ts";

export type ScratchOwner = Pick<SessionRecord, "id" | "role" | "cwd">;

export type ScratchPlace = {
  readonly cwd: string;
  readonly confinement: SessionConfinement;
};

/** The writable folder of each read-only session. No method rejects. */
export type SessionScratch = {
  prepare(s: ScratchOwner): Async<ScratchPlace, "scratch-failed">;
  reopen(s: ScratchOwner): Async<ScratchPlace, "scratch-failed">;
  remove(id: SessionId): Promise<void>;
  /** Removes every folder of this installation whose session `keep` does not want. */
  sweep(keep: (id: SessionId) => Promise<boolean>): Promise<void>;
};

export type SessionScratchDeps = {
  /** The projects roots, as configured and stored; resolved on every call. */
  roots(): Promise<readonly string[]>;
  dataDir: string;
  copyCheckout(from: string, to: string): Async<void, string>;
  logger: Logger;
};

const SCRATCH_DIR = ".livespec";
const OWNER_ONLY = 0o700;
const OWNER_SEARCH = 0o100;

/** A branch or a commit id (SHA-1 or SHA-256), the only things `HEAD` holds. */
const HEAD_CONTENT = /^(ref: refs\/\S+|[0-9a-f]{40}([0-9a-f]{24})?)\n?$/;
const HEAD_MAX_BYTES = 4096;

/** Roles that build and test, so they work in a copy of the checkout. */
const COPY_ROLES: readonly SessionRole[] = ["reviewer", "verifier"];

/** A refusal whose message is safe to show: it names a step and never a path. */
class ScratchRefused extends Error {
  override readonly name = "ScratchRefused";
}

/** Where scratch folders may lie, resolved at the time of the call. */
type Area = {
  readonly roots: readonly string[];
  readonly locked: readonly string[];
  readonly installation: string;
};

async function resolveArea(d: SessionScratchDeps): Promise<Area> {
  const configured = await d.roots();
  return {
    roots: await realPaths(configured),
    locked: await lockedPaths(configured, d.dataDir),
    installation: installationId(await realpath(d.dataDir)),
  };
}

const statIfAny = (path: string) =>
  lstat(path).catch((error: unknown) => {
    if (errorCode(error) === "ENOENT") return undefined;
    throw error;
  });

/** A folder itself, not a link to one. */
const isRealFolder = async (path: string) => (await statIfAny(path))?.isDirectory() === true;

const homeUnder = (root: string, area: Area) => join(root, SCRATCH_DIR, area.installation);

/** The installation folder under `root`, when it and `.livespec` are real folders. */
async function existingHome(root: string, area: Area): Promise<string | undefined> {
  const home = homeUnder(root, area);
  const real = (await isRealFolder(join(root, SCRATCH_DIR))) && (await isRealFolder(home));
  return real ? home : undefined;
}

/** The session's folder, under whichever root it was made. */
async function findFolder(id: SessionId, area: Area): Promise<string | undefined> {
  for (const root of area.roots) {
    const home = await existingHome(root, area);
    if (home !== undefined && (await isRealFolder(join(home, id)))) return join(home, id);
  }
  return undefined;
}

async function ensureRealFolder(path: string): Promise<void> {
  await mkdir(path).catch((error: unknown) => {
    if (errorCode(error) !== "EEXIST") throw error;
  });
  if (!(await isRealFolder(path))) throw new ScratchRefused("a scratch folder is not a folder");
}

/** The real checkout and the empty place for its session's folder. */
async function placeFor(s: ScratchOwner, area: Area) {
  const checkout = await realpath(s.cwd);
  const root = rootOf(checkout, area.roots);
  if (root === undefined) throw new ScratchRefused("the checkout is outside every projects root");
  return { checkout, root, folder: join(homeUnder(root, area), s.id) };
}

/** Makes `tmp` inside the session's folder; anything else found under that name is unlinked. */
async function ensureTmp(folder: string): Promise<void> {
  const tmp = join(folder, "tmp");
  await chmod(folder, OWNER_ONLY);
  if (!(await isRealFolder(tmp))) {
    await rm(tmp, { force: true });
    await mkdir(tmp);
  }
  await chmod(tmp, OWNER_ONLY);
}

async function makeFolder(s: ScratchOwner, area: Area) {
  const place = await placeFor(s, area);
  await ensureRealFolder(join(place.root, SCRATCH_DIR));
  await ensureRealFolder(homeUnder(place.root, area));
  await removeTree(place.folder);
  await mkdir(place.folder);
  await ensureTmp(place.folder);
  return place;
}

/**
 * Git passes over a git folder without a sound `HEAD`, `objects` and `refs` and takes one
 * further up, which the agent may have made to lead to the clone.
 */
async function isUsableGitFolder(git: string): Promise<boolean> {
  for (const name of ["objects", "refs"]) {
    const stats = await statIfAny(join(git, name));
    if (stats?.isDirectory() !== true || (stats.mode & OWNER_SEARCH) === 0) return false;
  }
  const head = await statIfAny(join(git, "HEAD"));
  if (head?.isFile() !== true || head.size > HEAD_MAX_BYTES) return false;
  return HEAD_CONTENT.test(await readFile(join(git, "HEAD"), "utf8"));
}

/**
 * The daemon runs git and writes excludes in the copy, outside the sandbox, on files the
 * agent controlled: nothing on that way may be a link or lead to another git folder.
 */
async function requireOwnCopy(work: string): Promise<void> {
  for (const folder of [work, join(work, ".git"), join(work, ".git/info")]) {
    if (!(await isRealFolder(folder))) {
      throw new ScratchRefused("the working copy is missing or was replaced");
    }
  }
  const exclude = await statIfAny(join(work, ".git/info/exclude"));
  // A hard link is a link too: writing it would change the file it shares.
  if (exclude !== undefined && (!exclude.isFile() || exclude.nlink > 1)) {
    throw new ScratchRefused("the exclude file of the working copy was replaced");
  }
  if (
    (await statIfAny(join(work, ".git/commondir"))) !== undefined ||
    !(await isUsableGitFolder(join(work, ".git")))
  ) {
    throw new ScratchRefused("the working copy leads to another git folder");
  }
}

const placeOf = (s: ScratchOwner, folder: string, area: Area): ScratchPlace => ({
  cwd: COPY_ROLES.includes(s.role) ? join(folder, "work") : s.cwd,
  confinement: { lockedPaths: area.locked, scratch: folder, tmp: join(folder, "tmp") },
});

const causeOf = (error: unknown) => ({
  error: errorName(error),
  code: errorCode(error),
});

export function createSessionScratch(d: SessionScratchDeps): SessionScratch {
  const notRemoved = (fields: Record<string, unknown>) =>
    d.logger.warn("session scratch not removed", fields);
  const notSwept = (fields: Record<string, unknown>) =>
    d.logger.warn("session scratch not swept", fields);

  async function discard(id: SessionId, folder: string): Promise<void> {
    await removeTree(folder).catch((error: unknown) =>
      notRemoved({ sessionId: id, ...causeOf(error) }),
    );
  }

  async function copyInto(s: ScratchOwner, checkout: string, work: string): Promise<void> {
    const startedAt = performance.now();
    // shortcut: a running copy cannot be cancelled, so stop and dispose wait for it and the scheduler serves nothing else; add a signal and copy outside the pass once the app opens reviewers (issue: pending)
    const copied = await d.copyCheckout(checkout, work);
    if (!copied.ok) throw new ScratchRefused(copied.error.message);
    d.logger.info("working copy made", {
      sessionId: s.id,
      durationMs: Math.round(performance.now() - startedAt),
    });
  }

  async function create(s: ScratchOwner, area: Area): Promise<ScratchPlace> {
    const { checkout, folder } = await makeFolder(s, area);
    const place = placeOf(s, folder, area);
    if (!COPY_ROLES.includes(s.role)) return place;
    try {
      await copyInto(s, checkout, place.cwd);
    } catch (error) {
      await discard(s.id, folder);
      throw error;
    }
    return place;
  }

  async function reuse(s: ScratchOwner, area: Area): Promise<ScratchPlace> {
    // A checkout that is gone cannot be written to; one that is there must be locked.
    const [checkout] = await realPaths([s.cwd]);
    if (checkout !== undefined && rootOf(checkout, area.roots) === undefined) {
      throw new ScratchRefused("the checkout is outside every projects root");
    }
    const folder = await findFolder(s.id, area);
    if (COPY_ROLES.includes(s.role)) {
      // The copy stands on its own: the checkout it came from may be gone by now.
      if (folder === undefined) throw new ScratchRefused("the working copy is missing");
      await ensureTmp(folder);
      await requireOwnCopy(join(folder, "work"));
      return placeOf(s, folder, area);
    }
    if (checkout === undefined) throw new ScratchRefused("the checkout is missing");
    if (folder === undefined) return create(s, area);
    await ensureTmp(folder);
    return placeOf(s, folder, area);
  }

  async function attempt(
    s: ScratchOwner,
    make: (s: ScratchOwner, area: Area) => Promise<ScratchPlace>,
  ): Async<ScratchPlace, "scratch-failed"> {
    try {
      return ok(await make(s, await resolveArea(d)));
    } catch (error) {
      d.logger.warn("session scratch not ready", { sessionId: s.id, ...causeOf(error) });
      const message =
        error instanceof ScratchRefused
          ? error.message
          : "the scratch folder could not be prepared";
      return err(domainError("scratch-failed", message));
    }
  }

  async function removeUnder(root: string, id: SessionId, area: Area): Promise<void> {
    try {
      const home = await existingHome(root, area);
      if (home !== undefined) await discard(id, join(home, id));
    } catch (error) {
      notRemoved({ sessionId: id, ...causeOf(error) });
    }
  }

  async function sweepUnder(
    root: string,
    area: Area,
    keep: (id: SessionId) => Promise<boolean>,
  ): Promise<void> {
    try {
      const home = await existingHome(root, area);
      if (home === undefined) return;
      for (const entry of await readdir(home, { withFileTypes: true })) {
        const parsed = parseId("session", entry.name);
        if (!entry.isDirectory() || !parsed.ok) continue;
        const id = parsed.value;
        try {
          if (!(await keep(id))) await discard(id, join(home, id));
        } catch (error) {
          notSwept({ sessionId: id, ...causeOf(error) });
        }
      }
    } catch (error) {
      notSwept(causeOf(error));
    }
  }

  return {
    prepare: (s) => attempt(s, create),
    reopen: (s) => attempt(s, reuse),
    async remove(id) {
      try {
        const area = await resolveArea(d);
        for (const root of area.roots) await removeUnder(root, id, area);
      } catch (error) {
        notRemoved({ sessionId: id, ...causeOf(error) });
      }
    },
    async sweep(keep) {
      try {
        const area = await resolveArea(d);
        for (const root of area.roots) await sweepUnder(root, area, keep);
      } catch (error) {
        notSwept(causeOf(error));
      }
    },
  };
}
