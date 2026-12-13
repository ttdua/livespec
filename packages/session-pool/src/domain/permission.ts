import type { PermissionReason, SessionRole } from "@livespec/contracts";

const READ_ONLY_ROLES: readonly SessionRole[] = ["shaping", "scout", "reviewer", "verifier"];
const WRITE_KINDS: readonly string[] = ["edit", "delete", "move"];

export type PermissionInput = {
  readonly role: SessionRole;
  readonly cwd: string;
  readonly toolKind: string;
  /** Already resolved through symbolic links. */
  readonly locations: readonly string[];
};

export type PermissionDecision = {
  readonly decision: "allowed" | "denied";
  readonly reason: PermissionReason;
};

/** Lexical normalisation of an absolute POSIX path; `undefined` for a relative one. */
function normalise(path: string): string | undefined {
  if (!path.startsWith("/")) return undefined;
  const out: string[] = [];
  for (const part of path.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") out.pop();
    else out.push(part);
  }
  return `/${out.join("/")}`;
}

function inside(root: string, path: string): boolean {
  if (root === "/") return true;
  return path === root || path.startsWith(`${root}/`);
}

const deny = (reason: PermissionReason): PermissionDecision => ({ decision: "denied", reason });

/** Checks in order: location present, inside the worktree, role may use the kind. */
export function decidePermission(i: PermissionInput): PermissionDecision {
  if (i.locations.length === 0) return deny("no-location");
  const root = normalise(i.cwd);
  const paths = i.locations.map(normalise);
  if (root === undefined || paths.some((p) => p === undefined || !inside(root, p))) {
    return deny("outside-worktree");
  }
  if (READ_ONLY_ROLES.includes(i.role) && WRITE_KINDS.includes(i.toolKind)) {
    return deny("role-read-only");
  }
  return { decision: "allowed", reason: "inside-worktree" };
}
