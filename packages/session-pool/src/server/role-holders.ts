import type { SessionId } from "@livespec/contracts";
import { isNumberedRole } from "../domain/role.ts";
import type { SessionSubject } from "../domain/values.ts";
import type { SessionRecord, SessionRepository } from "../store/index.ts";

/**
 * Who holds a role now: the session of it stored last, in whatever state it is. A role is a subject,
 * a session role and a role key.
 */
export type RoleHolders = {
  /** The holder of the role of session `s`; `undefined` for an unknown id. */
  of(s: SessionId): Promise<SessionRecord | undefined>;
  /** The holder of the main role of a change, or of the Shaping role of a Shaping. */
  ofSubject(subject: SessionSubject): Promise<SessionRecord | undefined>;
};

type Role = Pick<SessionRecord, "subject" | "role" | "roleKey">;

/** Names the role of a session; equal for two sessions only when they belong to the same role. */
export const roleOf = (s: Role): string =>
  JSON.stringify([s.subject.kind, s.subject.id, s.role, s.roleKey]);

/** The ids of the holders among all sessions of one subject, given in the order they were stored. */
export function holderIds(sessions: readonly SessionRecord[]): ReadonlySet<SessionId> {
  return new Set(new Map(sessions.map((s) => [roleOf(s), s.id])).values());
}

/** Every session of a role in the order they were stored; the last one holds it. */
export async function sessionsOfRole(
  repo: Pick<SessionRepository, "listBySubject">,
  role: Role,
): Promise<readonly SessionRecord[]> {
  const name = roleOf(role);
  return (await repo.listBySubject(role.subject)).filter((s) => roleOf(s) === name);
}

/** Whether a session stored later holds the role of `s`. */
export async function hasLostRole(
  repo: Pick<SessionRepository, "listBySubject">,
  s: SessionRecord,
): Promise<boolean> {
  const holder = (await sessionsOfRole(repo, s)).at(-1);
  return holder !== undefined && holder.id !== s.id;
}

/** The number of the next session of a main or Shaping role, from 1; `null` for any other role. */
export async function nextGeneration(
  repo: Pick<SessionRepository, "listBySubject">,
  role: Role,
): Promise<number | null> {
  if (!isNumberedRole(role.role)) return null;
  const used = (await sessionsOfRole(repo, role)).map((s) => s.generation ?? 0);
  return Math.max(0, ...used) + 1;
}

/** Reads through `repo` only, so a repository bound to a transaction answers inside it. */
export function createRoleHolders(
  repo: Pick<SessionRepository, "find" | "listBySubject">,
): RoleHolders {
  return {
    async of(s) {
      const asked = await repo.find(s);
      return asked === undefined ? undefined : (await sessionsOfRole(repo, asked)).at(-1);
    },
    async ofSubject(subject) {
      const role = subject.kind === "change" ? "main" : "shaping";
      return (await repo.listBySubject(subject)).findLast((s) => s.role === role);
    },
  };
}
