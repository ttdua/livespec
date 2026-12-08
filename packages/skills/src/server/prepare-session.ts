import { domainError, err, ok, type Async } from "@livespec/contracts";
import type { DeliveryWarning, PrepareRequest, PreparedSession } from "../domain/values.ts";
import { readRepos, type SkillLibraryDeps } from "./deps.ts";
import {
  deliverFlag,
  deliverInline,
  deliverProjectDir,
  type Delivered,
  type PathedSkill,
} from "./deliver.ts";
import { pinSet, type Pinned } from "./pin.ts";
import { buildRecord, itemsFor } from "./record.ts";
import { reuseSession } from "./reuse.ts";
import { createKeyedSerial } from "./serial.ts";
import { inUnit } from "./source-support.ts";

type PrepareError = "pack-not-found" | "invalid-skill" | "invalid-request" | "exclude-failed";

/** A project-dir request needs an existing worktree; the other methods need nothing. */
async function validate(deps: SkillLibraryDeps, req: PrepareRequest): Promise<string | null> {
  if (req.delivery !== "project-dir") return null;
  if (req.worktreeDir === undefined) return "project-dir delivery needs a worktree directory";
  if (!(await deps.links.isDirectory(req.worktreeDir))) {
    return `the worktree directory ${req.worktreeDir} does not exist`;
  }
  return null;
}

async function materialise(
  deps: SkillLibraryDeps,
  pinned: readonly Pinned[],
): Promise<readonly PathedSkill[]> {
  const out: PathedSkill[] = [];
  for (const p of pinned) {
    const path = await deps.materialiser.ensure({
      name: p.name,
      contentHash: p.contentHash,
      files: p.files,
    });
    out.push({ name: p.name, path });
  }
  return out;
}

async function deliver(
  deps: SkillLibraryDeps,
  req: PrepareRequest,
  pinned: readonly Pinned[],
  paths: readonly PathedSkill[],
): Async<Delivered, "exclude-failed"> {
  if (req.delivery === "flag") return ok(deliverFlag(paths));
  if (req.delivery === "inline") return ok(deliverInline(pinned));
  return deliverProjectDir(deps, req.worktreeDir ?? "", paths);
}

const collisions = (names: ReadonlySet<string>, d: Delivered): DeliveryWarning[] =>
  d.results
    .filter((r) => r.outcome === "delivered" && names.has(r.name))
    .map((r) => ({ code: "skill-collision", skill: r.name }));

async function first(
  deps: SkillLibraryDeps,
  req: PrepareRequest,
): Async<PreparedSession, PrepareError> {
  const refused = await validate(deps, req);
  if (refused !== null) return err(domainError("invalid-request", refused));
  const pinnedSet = await pinSet(deps, req);
  if (!pinnedSet.ok) return pinnedSet;
  const { set, pinned } = pinnedSet.value;
  const paths = await materialise(deps, pinned);
  const own = await deps.scanner.names(
    req.worktreeDir === undefined ? {} : { worktreeDir: req.worktreeDir },
  );
  const delivered = await deliver(deps, req, pinned, paths);
  if (!delivered.ok) return delivered;
  const d = delivered.value;
  const record = buildRecord(
    req,
    itemsFor(set, d.results),
    [...d.warnings, ...collisions(own, d)],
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
