import type { MainSessions } from "@livespec/changes";
import {
  domainError,
  err,
  idOf,
  ok,
  type ChangeId,
  type ProjectId,
  type SessionId,
} from "@livespec/contracts";
import type { SessionPool } from "@livespec/session-pool/server";

type Pool = Pick<SessionPool, "open" | "replace" | "interrupt" | "close">;

export type FixtureSessions = MainSessions & {
  /** From now on the main sessions of the project are sessions of the pool. */
  usePool(projectId: ProjectId): void;
  /** Forgets the projects of `usePool` and their sessions. */
  clear(): void;
};

/** The worktree path of a seeded change; nothing exists there. */
export const fixtureWorktree = (changeId: ChangeId): string => `/fixture/${changeId}`;

const unavailable = (message: string) => err(domainError("unavailable", message));

/**
 * Dev main sessions. Those of a `usePool` project run in the session pool; every other open or
 * replace answers a numbered fake id and opens nothing. `pool` is asked on use: the adapters exist
 * before the app scope.
 */
export function createFixtureSessions(pool: () => Promise<Pool>): FixtureSessions {
  let n = 0;
  const projects = new Set<ProjectId>();
  const pooled = new Set<SessionId>();
  const nextFake = () => ok(idOf("session", `fixture-session-${++n}`));
  const remembered = (id: SessionId) => {
    pooled.add(id);
    return ok(id);
  };
  return {
    usePool: (projectId) => void projects.add(projectId),
    clear() {
      projects.clear();
      pooled.clear();
    },
    async open({ projectId, changeId, generation }) {
      if (!projects.has(projectId)) return nextFake();
      const opened = await (
        await pool()
      ).open({
        projectId,
        subject: { kind: "change", id: changeId },
        role: "main",
        cwd: fixtureWorktree(changeId),
        work: { kind: "main", phase: "specify", areas: [], ui: false },
        phaseKind: "specify",
        generation,
        taskId: `change:${changeId}`,
      });
      return opened.ok ? remembered(opened.value) : unavailable(opened.error.message);
    },
    async replace({ from, generation }) {
      if (!pooled.has(from)) return nextFake();
      const replaced = await (await pool()).replace(from, generation);
      return replaced.ok ? remembered(replaced.value) : unavailable(replaced.error.message);
    },
    async interrupt(session) {
      if (!pooled.has(session)) return ok(undefined);
      const done = await (await pool()).interrupt(session);
      return done.ok ? ok(undefined) : unavailable(done.error.message);
    },
    async close(session) {
      if (pooled.has(session)) await (await pool()).close(session);
    },
  };
}
