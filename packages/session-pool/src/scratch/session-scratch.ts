import { chmod, mkdir, readdir, rm } from "node:fs/promises";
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
import { isWithin } from "../sandbox/confinement.ts";
import type { SessionRecord } from "../store/index.ts";
import {
  existingHome,
  findFolder,
  homeUnder,
  resolveArea,
  ROOT_MOVED,
  SCRATCH_DIR,
  type Area,
} from "./area.ts";
import {
  chmodFolderItself,
  ensureRealFolder,
  isRealFolder,
  OWNER_ONLY,
  ScratchRefused,
} from "./folder.ts";
import { realPaths, rootOf } from "./paths.ts";
import { createLocator } from "./real-location.ts";
import { REMOVING_PREFIX, removeSessionFolder } from "./removal.ts";
import { removeTree } from "./remove-tree.ts";

export type ScratchOwner = Pick<SessionRecord, "id" | "role" | "cwd" | "projectId">;

export type ScratchPlace = {
  readonly cwd: string;
  readonly confinement: SessionConfinement;
  /** What the session's activity has to say about the folders that were not opened. */
  readonly warnings: readonly string[];
};

/** What a session that builds may write besides its scratch folder; absolute, real and existing. */
export type OpenedFolders = {
  readonly paths: readonly string[];
  readonly files: readonly string[];
  readonly warnings: readonly string[];
};

/**
 * The writable folder of each read-only session. No method rejects.
 *
 * A projects root or the data directory that leads elsewhere than it first did makes `prepare`
 * and `reopen` fail, and `remove` and `sweep` leave it alone, until the daemon is restarted.
 */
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
  /**
   * The folders opened for a `reviewer` or `verifier` whose `cwd` is its real checkout. Nothing
   * outside the checkout that it answers may equal, hold or lie in one of `lockedPaths`;
   * `checkoutRoots` are the ones of them that are projects roots holding the checkout. A rejection
   * fails `prepare` or `reopen`.
   */
  openFolders(
    s: ScratchOwner,
    lockedPaths: readonly string[],
    checkoutRoots: readonly string[],
  ): Promise<OpenedFolders>;
  logger: Logger;
};

/** Roles that build and test, so they also write build folders and toolchain caches. */
const BUILDING_ROLES: readonly SessionRole[] = ["reviewer", "verifier"];

const NOTHING_OPENED: OpenedFolders = { paths: [], files: [], warnings: [] };

const OUTSIDE_ROOTS = "the checkout is outside every projects root";

/** The real checkout. Throws when it is gone or lies where nothing is locked. */
async function lockedCheckout(cwd: string, area: Area) {
  const [checkout] = await realPaths([cwd]);
  if (checkout === undefined) throw new ScratchRefused("the checkout is missing");
  const root = rootOf(checkout, area.roots);
  if (root === undefined) throw new ScratchRefused(OUTSIDE_ROOTS);
  return { checkout, root };
}

/** The real checkout and the empty place for its session's folder. */
async function placeFor(s: ScratchOwner, area: Area) {
  const { checkout, root } = await lockedCheckout(s.cwd, area);
  const home = homeUnder(root, area);
  return { checkout, home, folder: join(home, s.id), root };
}

/** Makes `tmp` inside the session's folder; anything else found under that name is unlinked. */
async function ensureTmp(folder: string): Promise<void> {
  const tmp = join(folder, "tmp");
  await chmod(folder, OWNER_ONLY);
  if (!(await isRealFolder(tmp))) {
    await rm(tmp, { force: true });
    await mkdir(tmp);
  }
  await chmodFolderItself(tmp, OWNER_ONLY);
}

async function makeFolder(s: ScratchOwner, area: Area) {
  const place = await placeFor(s, area);
  await ensureRealFolder(join(place.root, SCRATCH_DIR));
  await ensureRealFolder(place.home);
  await removeSessionFolder(place.home, s.id);
  await mkdir(place.folder);
  return place;
}

const causeOf = (error: unknown) => ({
  error: errorName(error),
  code: errorCode(error),
});

export function createSessionScratch(d: SessionScratchDeps): SessionScratch {
  const notRemoved = (fields: Record<string, unknown>) =>
    d.logger.warn("session scratch not removed", fields);
  const notSwept = (fields: Record<string, unknown>) =>
    d.logger.warn("session scratch not swept", fields);
  const locate = createLocator();

  /** The area for a removal; a root that moved is left out of it and reported. */
  async function areaForRemoval(report: typeof notRemoved, fields: Record<string, unknown>) {
    const area = await resolveArea(d, locate);
    if (area.rootMoved) report({ ...fields, reason: ROOT_MOVED });
    return area;
  }

  async function discard(id: SessionId, home: string): Promise<void> {
    await removeSessionFolder(home, id).catch((error: unknown) =>
      notRemoved({ sessionId: id, ...causeOf(error) }),
    );
  }

  async function placeOf(
    s: ScratchOwner,
    checkout: string,
    folder: string,
    area: Area,
  ): Promise<ScratchPlace> {
    const opened = BUILDING_ROLES.includes(s.role)
      ? await d.openFolders(
          { ...s, cwd: checkout },
          area.locked,
          area.roots.filter((root) => isWithin(checkout, root)),
        )
      : NOTHING_OPENED;
    return {
      cwd: s.cwd,
      confinement: {
        lockedPaths: area.locked,
        scratch: folder,
        tmp: join(folder, "tmp"),
        writablePaths: opened.paths,
        writableFiles: opened.files,
      },
      warnings: opened.warnings,
    };
  }

  async function create(s: ScratchOwner, area: Area): Promise<ScratchPlace> {
    const { checkout, home, folder } = await makeFolder(s, area);
    try {
      await ensureTmp(folder);
      return await placeOf(s, checkout, folder, area);
    } catch (error) {
      await discard(s.id, home);
      throw error;
    }
  }

  async function reuse(s: ScratchOwner, area: Area): Promise<ScratchPlace> {
    const { checkout } = await lockedCheckout(s.cwd, area);
    const folder = await findFolder(s.id, area);
    if (folder === undefined) return create(s, area);
    await ensureTmp(folder);
    return placeOf(s, checkout, folder, area);
  }

  async function attempt(
    s: ScratchOwner,
    make: (s: ScratchOwner, area: Area) => Promise<ScratchPlace>,
  ): Async<ScratchPlace, "scratch-failed"> {
    try {
      const area = await resolveArea(d, locate);
      if (area.rootMoved) throw new ScratchRefused(ROOT_MOVED);
      return ok(await make(s, area));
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
        const area = await areaForRemoval(notRemoved, { sessionId: id });
        for (const root of area.roots) await removeUnder(root, id, area);
      } catch (error) {
        notRemoved({ sessionId: id, ...causeOf(error) });
      }
    },
    async sweep(keep) {
      try {
        const area = await areaForRemoval(notSwept, {});
        for (const root of area.roots) await sweepUnder(root, area, keep);
      } catch (error) {
        notSwept(causeOf(error));
      }
    },
  };
}
