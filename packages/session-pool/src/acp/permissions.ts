import { lstat, readlink, realpath } from "node:fs/promises";
import { basename, dirname, isAbsolute, join } from "node:path";
import type { SessionRole, SessionUpdate } from "@livespec/contracts";
import { decidePermission, type PermissionDecision } from "../domain/permission.ts";
import type { PathResolver, PermissionAnswer, PermissionAsk } from "./protocol.ts";

const MISSING = new Set(["ENOENT", "ENOTDIR"]);
const MAX_LINK_HOPS = 40;
const codeOf = (e: unknown) => (e instanceof Error && "code" in e ? e.code : undefined);

/** Where one resolution pass stopped: a finished path, or a dangling link to follow. */
type Pass = { readonly done: string } | { readonly link: string };

/** Resolves as far as the disk allows; a missing component that is a symlink returns its target. */
async function resolvePass(path: string): Promise<Pass> {
  const missing: string[] = [];
  // No lexical normalisation first: `link/..` must resolve through the link, as the OS does.
  let current = path;
  for (;;) {
    try {
      return { done: join(await realpath(current), ...missing) };
    } catch (error) {
      if (!MISSING.has(String(codeOf(error)))) throw error;
      const link = await danglingTarget(current);
      if (link !== undefined) return { link: join(link, ...missing) };
      const parent = dirname(current);
      if (parent === current) throw error;
      missing.unshift(basename(current));
      current = parent;
    }
  }
}

/** The target of `path` when it is a symbolic link, `undefined` when it is not a link. */
async function danglingTarget(path: string): Promise<string | undefined> {
  try {
    const stat = await lstat(path);
    if (!stat.isSymbolicLink()) return undefined;
  } catch (error) {
    if (MISSING.has(String(codeOf(error)))) return undefined;
    throw error;
  }
  const target = await readlink(path);
  return isAbsolute(target) ? target : join(dirname(path), target);
}

/**
 * Resolves symbolic links, including dangling ones, as the OS would when the path is created.
 * Throws when the path cannot be resolved (a loop, too many hops, a permission error).
 */
export const nodePathResolver: PathResolver = {
  async realpathOfDeepestExisting(path) {
    let target = path;
    for (let hops = 0; hops < MAX_LINK_HOPS; hops++) {
      const pass = await resolvePass(target);
      if ("done" in pass) return pass.done;
      target = pass.link;
    }
    throw new Error(`too many symbolic links resolving ${basename(path)}`);
  },
};

export type PermissionContext = {
  readonly role: SessionRole;
  /** The session cwd, already resolved through symbolic links. */
  readonly cwd: string;
  readonly paths: PathResolver;
};

type Permission = {
  readonly answer: PermissionAnswer;
  readonly update: Extract<SessionUpdate, { kind: "permission" }>;
};

/** Absolute locations resolved through symbolic links; relative ones are kept as they are. */
async function resolveAll(paths: PathResolver, locations: readonly string[]) {
  return Promise.all(
    locations.map((l) => (isAbsolute(l) ? paths.realpathOfDeepestExisting(l) : Promise.resolve(l))),
  );
}

function chooseOption(ask: PermissionAsk, d: PermissionDecision): PermissionAnswer {
  // `allow_always` is never chosen: every request is decided on its own.
  const kind = d.decision === "allowed" ? "allow_once" : "reject_once";
  const option = ask.options.find((o) => o.kind === kind);
  return option === undefined
    ? { outcome: "cancelled" }
    : { outcome: "selected", optionId: option.id };
}

/** Answers a permission request at once by the policy; the update carries no tool arguments. */
export async function answerPermission(
  ctx: PermissionContext,
  ask: PermissionAsk,
): Promise<Permission> {
  const toolKind = ask.toolKind ?? "other";
  // A location that cannot be resolved is not proven inside the worktree: deny it.
  const decision = await resolveAll(ctx.paths, ask.locations).then(
    (locations) => decidePermission({ role: ctx.role, cwd: ctx.cwd, toolKind, locations }),
    (): PermissionDecision => ({ decision: "denied", reason: "outside-worktree" }),
  );
  return {
    answer: chooseOption(ask, decision),
    update: { kind: "permission", tool: ask.title ?? toolKind, toolKind, ...decision },
  };
}
