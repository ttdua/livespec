import { domainError, err, ok, type Async } from "@livespec/contracts";
import type {
  DeliveryItem,
  DeliveryRecord,
  PrepareRequest,
  PreparedSession,
} from "../domain/values.ts";
import { readRepos, type SkillLibraryDeps } from "./deps.ts";
import { nonEmptyFiles } from "./source-support.ts";
import {
  deliverFlag,
  deliverInline,
  deliverProjectDir,
  type FilesSkill,
  type PathedSkill,
} from "./deliver.ts";

type ReuseError = "invalid-request" | "exclude-failed";
const invalid = (message: string) => err(domainError("invalid-request", message));

/** A request must repeat the method and worktree the record was made with. */
function mismatch(record: DeliveryRecord, req: PrepareRequest): string | null {
  if (req.delivery !== record.method) {
    return `session ${record.sessionId} was prepared for ${record.method}, not ${req.delivery}`;
  }
  if ((req.worktreeDir ?? null) !== record.worktreeDir) {
    return `session ${record.sessionId} was prepared for another worktree`;
  }
  return null;
}

const deliveredItems = (record: DeliveryRecord): DeliveryItem[] =>
  record.items.filter((i) => i.outcome === "delivered");

/** Re-materialises the pinned folders; each must land on the stored path. */
async function restorePaths(
  deps: SkillLibraryDeps,
  items: readonly DeliveryItem[],
): Promise<readonly PathedSkill[] | string> {
  const repo = readRepos(deps.db);
  const out: PathedSkill[] = [];
  for (const item of items) {
    const files = nonEmptyFiles(item.contentHash, await repo.readFiles(item.contentHash));
    const path = await deps.materialiser.ensure({
      name: item.name,
      contentHash: item.contentHash,
      files,
    });
    if (item.path !== null && item.path !== path) {
      return `skill ${item.name} is now materialised at ${path}, not ${item.path}`;
    }
    out.push({ name: item.name, path });
  }
  return out;
}

/**
 * Rebuilds the result of a stored record. Nothing is re-resolved and no warning is recorded;
 * `project-dir` inspects, excludes and links again in the order of a first delivery.
 */
export async function reuseSession(
  deps: SkillLibraryDeps,
  record: DeliveryRecord,
  req: PrepareRequest,
): Async<PreparedSession, ReuseError> {
  const refused = mismatch(record, req);
  if (refused !== null) return invalid(refused);
  const delivered = deliveredItems(record);
  if (record.method === "inline") {
    const repo = readRepos(deps.db);
    const skills: FilesSkill[] = [];
    for (const i of delivered)
      skills.push({
        name: i.name,
        files: nonEmptyFiles(i.contentHash, await repo.readFiles(i.contentHash)),
      });
    return ok({ record, skillPaths: [], links: [], inlineText: deliverInline(skills).inlineText });
  }
  const paths = await restorePaths(deps, delivered);
  if (typeof paths === "string") return invalid(paths);
  if (record.method === "flag") {
    return ok({ record, skillPaths: deliverFlag(paths).skillPaths, links: [], inlineText: "" });
  }
  const worktreeDir = record.worktreeDir;
  if (worktreeDir === null || !(await deps.links.isDirectory(worktreeDir))) {
    return invalid("the worktree directory does not exist");
  }
  const d = await deliverProjectDir(deps, worktreeDir, paths);
  if (!d.ok) return d;
  return ok({ record, skillPaths: [], links: d.value.links, inlineText: "" });
}
