import type { SessionId } from "@livespec/contracts";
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

const roleOf = (s: SessionRecord): string => JSON.stringify([s.role, s.roleKey]);

/** The ids of the holders among all sessions of one subject, given in the order they were stored. */
export function holderIds(sessions: readonly SessionRecord[]): ReadonlySet<SessionId> {
  return new Set(new Map(sessions.map((s) => [roleOf(s), s.id])).values());
}

/** Reads through `repo` only, so a repository bound to a transaction answers inside it. */
export function createRoleHolders(
  repo: Pick<SessionRepository, "find" | "listBySubject">,
): RoleHolders {
  const lastOf = async (
    subject: SessionSubject,
    matches: (s: SessionRecord) => boolean,
  ): Promise<SessionRecord | undefined> => (await repo.listBySubject(subject)).findLast(matches);

  return {
    async of(s) {
      const asked = await repo.find(s);
      if (asked === undefined) return undefined;
      return lastOf(asked.subject, (other) => roleOf(other) === roleOf(asked));
    },
    ofSubject: (subject) =>
      lastOf(subject, (s) => s.role === (subject.kind === "change" ? "main" : "shaping")),
  };
}
