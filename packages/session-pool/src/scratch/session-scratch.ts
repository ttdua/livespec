import { chmod, constants, mkdir, open, readdir, realpath, rm } from "node:fs/promises";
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
import {
  existingHome,
  findFolder,
  homeUnder,
  resolveArea,
  SCRATCH_DIR,
  type Area,
} from "./area.ts";
import { ensureRealFolder, isRealFolder, OWNER_ONLY, ScratchRefused } from "./folder.ts";
import { requireOwnCopy } from "./own-copy.ts";
import { realPaths, rootOf } from "./paths.ts";
import { REMOVING_PREFIX, removeSessionFolder } from "./removal.ts";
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

/** Roles that build and test, so they work in a copy of the checkout. */
const COPY_ROLES: readonly SessionRole[] = ["reviewer", "verifier"];

/** The real checkout and the empty place for its session's folder. */
async function placeFor(s: ScratchOwner, area: Area) {
  const checkout = await realpath(s.cwd);
  const root = rootOf(checkout, area.roots);
  if (root === undefined) throw new ScratchRefused("the checkout is outside every projects root");
  const home = homeUnder(root, area);
  return { checkout, root, home, folder: join(home, s.id) };
}

const OPEN_FOLDER_ITSELF = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_DIRECTORY;

/** Makes `tmp` inside the session's folder; anything else found under that name is unlinked. */
async function ensureTmp(folder: string): Promise<void> {
  const tmp = join(folder, "tmp");
  await chmod(folder, OWNER_ONLY);
  if (!(await isRealFolder(tmp))) {
    await rm(tmp, { force: true });
    await mkdir(tmp);
  }
  // A process of the session may still swap `tmp` for a link, so the mode is changed through
  // a handle on the folder itself.
  const handle = await open(tmp, OPEN_FOLDER_ITSELF);
  try {
    await handle.chmod(OWNER_ONLY);
  } finally {
    await handle.close();
  }
}

async function makeFolder(s: ScratchOwner, area: Area) {
  const place = await placeFor(s, area);
  await ensureRealFolder(join(place.root, SCRATCH_DIR));
  await ensureRealFolder(place.home);
  await removeSessionFolder(place.home, s.id);
  await mkdir(place.folder);
  return place;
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

  async function discard(id: SessionId, home: string): Promise<void> {
    await removeSessionFolder(home, id).catch((error: unknown) =>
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
    const { checkout, home, folder } = await makeFolder(s, area);
    const place = placeOf(s, folder, area);
    try {
      await ensureTmp(folder);
      if (COPY_ROLES.includes(s.role)) await copyInto(s, checkout, place.cwd);
    } catch (error) {
      await discard(s.id, home);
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
      if (home !== undefined) await discard(id, home);
    } catch (error) {
      notRemoved({ sessionId: id, ...causeOf(error) });
    }
  }

  async function finishRemoval(folder: string): Promise<void> {
    await removeTree(folder).catch((error: unknown) => notSwept(causeOf(error)));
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
        if (!entry.isDirectory()) continue;
        if (entry.name.startsWith(REMOVING_PREFIX)) {
          await finishRemoval(join(home, entry.name));
          continue;
        }
        const parsed = parseId("session", entry.name);
        if (!parsed.ok) continue;
        const id = parsed.value;
        try {
          if (!(await keep(id))) await discard(id, home);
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
