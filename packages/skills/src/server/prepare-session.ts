import { domainError, err, ok, type Async } from "@livespec/contracts";
import type { PrepareRequest, PreparedSession } from "../domain/values.ts";
import { readRepos, type SkillLibraryDeps } from "./deps.ts";
import {
  deliverFlag,
  deliverInline,
  deliverProjectDir,
  type Delivered,
  type PathedSkill,
} from "./deliver.ts";
import { collisionWarnings } from "./collisions.ts";
import { materialiseSet } from "./materialise-set.ts";
import { pinSet, type Pinned } from "./pin.ts";
import { buildRecord, itemsFor } from "./record.ts";
import { reuseSession } from "./reuse.ts";
import { createKeyedSerial } from "./serial.ts";
import { inUnit } from "./source-support.ts";

type PrepareError = "pack-not-found" | "invalid-skill" | "invalid-request" | "exclude-failed";

type Validated = { refused: string } | { worktreeDir: string | null };

/** A project-dir request needs an existing worktree; the other methods need nothing. */
async function validate(deps: SkillLibraryDeps, req: PrepareRequest): Promise<Validated> {
  if (req.delivery !== "project-dir") return { worktreeDir: null };
  if (req.worktreeDir === undefined) {
    return { refused: "project-dir delivery needs a worktree directory" };
  }
  if (!(await deps.links.isDirectory(req.worktreeDir))) {
    return { refused: `the worktree directory ${req.worktreeDir} does not exist` };
  }
  return { worktreeDir: req.worktreeDir };
}

async function deliver(
  deps: SkillLibraryDeps,
  req: PrepareRequest,
  pinned: readonly Pinned[],
  paths: readonly PathedSkill[],
  worktreeDir: string | null,
): Async<Delivered, "exclude-failed"> {
  if (req.delivery === "flag") return ok(deliverFlag(paths));
  if (req.delivery === "inline") return ok(deliverInline(pinned));
  if (worktreeDir === null)
    throw new Error("project-dir delivery reached without a validated worktree");
  return deliverProjectDir(deps, worktreeDir, paths);
}

async function first(
  deps: SkillLibraryDeps,
  req: PrepareRequest,
): Async<PreparedSession, PrepareError> {
  const checked = await validate(deps, req);
  if ("refused" in checked) return err(domainError("invalid-request", checked.refused));
  const pinnedSet = await pinSet(deps, req);
  if (!pinnedSet.ok) return pinnedSet;
  const { set, pinned } = pinnedSet.value;
  const paths = await materialiseSet(deps, pinned);
  const own = await deps.scanner.names(
    req.worktreeDir === undefined ? {} : { worktreeDir: req.worktreeDir },
  );
  const delivered = await deliver(deps, req, pinned, paths, checked.worktreeDir);
  if (!delivered.ok) return delivered;
  const d = delivered.value;
  const record = buildRecord(
    req,
    itemsFor(set, d.results),
    [...d.warnings, ...collisionWarnings(own, d.results)],
    deps.clock.now(),
  );
  await inUnit(deps, async (tx) => {
    for (const p of pinned) if (p.kind === "workflow") await tx.putFiles(p.contentHash, p.files);
    await tx.insertDelivery(record);
  });
  return ok({ record, skillPaths: d.skillPaths, links: d.links, inlineText: d.inlineText });
}

/** Reuses a stored record or prepares anew; calls for one session id run one at a time. */
export function createPrepareSession(
  deps: SkillLibraryDeps,
): (req: PrepareRequest) => Async<PreparedSession, PrepareError> {
  const serial = createKeyedSerial();
  return (req) =>
    serial(req.sessionId, async () => {
      const existing = await readRepos(deps.db).findDelivery(req.sessionId);
      return existing === undefined ? first(deps, req) : reuseSession(deps, existing, req);
    });
}
