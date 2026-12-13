import { realpath } from "node:fs/promises";
import { basename, dirname, isAbsolute, join } from "node:path";
import type { SessionRole, SessionUpdate } from "@livespec/contracts";
import { decidePermission, type PermissionDecision } from "../domain/permission.ts";
import type { PathResolver, PermissionAnswer, PermissionAsk } from "./protocol.ts";

const MISSING = new Set(["ENOENT", "ENOTDIR"]);
const codeOf = (e: unknown) => (e instanceof Error && "code" in e ? e.code : undefined);

/** Resolves symbolic links through the deepest existing ancestor (`node:fs` realpath). */
export const nodePathResolver: PathResolver = {
  async realpathOfDeepestExisting(path) {
    const missing: string[] = [];
    // No lexical normalisation first: `link/..` must resolve through the link, as the OS does.
    let current = path;
    for (;;) {
      try {
        return join(await realpath(current), ...missing);
      } catch (error) {
        const parent = dirname(current);
        if (!MISSING.has(String(codeOf(error))) || parent === current) throw error;
        missing.unshift(basename(current));
        current = parent;
      }
    }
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

/** A resolution failure leaves the path unresolved, so the policy denies it. */
async function resolveAll(paths: PathResolver, locations: readonly string[]) {
  return Promise.all(
    locations.map(async (l) =>
      isAbsolute(l) ? paths.realpathOfDeepestExisting(l).catch(() => l) : l,
    ),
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
  const locations = await resolveAll(ctx.paths, ask.locations);
  const decision = decidePermission({ role: ctx.role, cwd: ctx.cwd, toolKind, locations });
  return {
    answer: chooseOption(ask, decision),
    update: { kind: "permission", tool: ask.title ?? toolKind, toolKind, ...decision },
  };
}
