import { lstat, readlink, realpath } from "node:fs/promises";
import { basename, dirname, isAbsolute } from "node:path";
import type { SessionRole, SessionUpdate } from "@livespec/contracts";
import { decidePermission, type PermissionDecision } from "../domain/permission.ts";
import type { PathResolver, PermissionAnswer, PermissionAsk } from "./protocol.ts";

const MISSING = new Set(["ENOENT", "ENOTDIR"]);
const MAX_LINK_HOPS = 40;
const codeOf = (e: unknown) => (e instanceof Error && "code" in e ? e.code : undefined);

/**
 * Where one pass stopped: a fully resolved path, or a dangling link whose target (a string the
 * OS has not yet resolved) replaces the link and its missing tail. Strings are never normalised
 * here: `..` and `.` are left for the OS to resolve physically.
 */
type Pass = { readonly done: string; readonly tail: readonly string[] } | { readonly next: string };

/**
 * `realpath` of the deepest existing ancestor of `path`, plus the missing tail. A missing
 * component that is a symbolic link is followed: its target is joined to the physical parent
 * by string concatenation, and the next pass resolves it.
 */
async function resolvePass(path: string): Promise<Pass> {
  const missing: string[] = [];
  let current = path;
  for (;;) {
    try {
      return { done: await realpath(current), tail: missing };
    } catch (error) {
      if (!MISSING.has(String(codeOf(error)))) throw error;
      const target = await danglingTarget(current);
      if (target !== undefined) {
        return { next: join(target, missing) };
      }
      const parent = dirname(current);
      if (parent === current) throw error;
      missing.unshift(basename(current));
      current = parent;
    }
  }
}

/**
 * The raw target of `path` when it is a symbolic link, `undefined` when it is not. A relative
 * target is anchored at the physical parent of the link, never at the lexical one.
 */
async function danglingTarget(path: string): Promise<string | undefined> {
  try {
    const stat = await lstat(path);
    if (!stat.isSymbolicLink()) return undefined;
  } catch (error) {
    if (MISSING.has(String(codeOf(error)))) return undefined;
    throw error;
  }
  const target = await readlink(path);
  if (isAbsolute(target)) return target;
  return `${await realpath(dirname(path))}/${target}`;
}

/** Joins a resolved base with a missing tail by plain concatenation; no normalisation. */
function join(base: string, tail: readonly string[]): string {
  return tail.length === 0 ? base : [base.replace(/\/$/, ""), ...tail].join("/");
}

/**
 * Resolves symbolic links, including dangling ones, as the OS would when the path is created.
 * Throws when the path cannot be resolved (a loop, too many hops, a permission error), and when
 * the unresolved tail still holds `.` or `..`, which the policy cannot prove safe.
 */
export const nodePathResolver: PathResolver = {
  async realpathOfDeepestExisting(path) {
    let target = path;
    for (let hops = 0; hops < MAX_LINK_HOPS; hops++) {
      const pass = await resolvePass(target);
      if ("done" in pass) {
        // A `.` or `..` left in the tail was never resolved by the OS: not provable, so refuse.
        if (pass.tail.some((s) => s === "." || s === "..")) {
          throw new Error("unresolved dot segment in path");
        }
        return join(pass.done, pass.tail);
      }
      target = pass.next;
    }
    throw new Error("too many symbolic links");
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
