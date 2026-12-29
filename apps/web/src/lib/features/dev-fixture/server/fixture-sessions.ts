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
import type { SessionPool, SessionView } from "@livespec/session-pool/server";

type Pool = Pick<SessionPool, "open" | "replace" | "interrupt" | "close" | "listSessions">;

export type FixtureSessions = MainSessions & {
  /** From now on the main sessions of the project are sessions of the pool. */
  usePool(projectId: ProjectId): void;
  /** Forgets the projects of `usePool` and every change's session. */
  clear(): void;
};

/** The worktree path of a seeded change; nothing exists there. */
export const fixtureWorktree = (changeId: ChangeId): string => `/fixture/${changeId}`;

const unavailable = (message: string) => err(domainError("unavailable", message));

const isOver = ({ state }: SessionView): boolean => state === "closed" || state === "failed";

const openRequest = (projectId: ProjectId, changeId: ChangeId) =>
  ({
    projectId,
    subject: { kind: "change", id: changeId },
    role: "main",
    cwd: fixtureWorktree(changeId),
    work: { kind: "main", phase: "specify", areas: [], ui: false },
    phaseKind: "specify",
    taskId: `change:${changeId}`,
  }) as const;

/** What the fixture remembers of a change: its latest session, and whether the pool runs it. */
type Main = Readonly<{ session: SessionId; pooled: boolean }>;

/**
 * Dev main sessions. Those of a `usePool` project run in the session pool; every other change gets
 * a numbered fake id and opens nothing. `pool` is asked on use: the adapters exist before the app
 * scope.
 */
export function createFixtureSessions(pool: () => Promise<Pool>): FixtureSessions {
  let n = 0;
  const projects = new Set<ProjectId>();
  const mains = new Map<ChangeId, Main>();

  const remember = (changeId: ChangeId, session: SessionId, pooled: boolean) => {
    mains.set(changeId, { session, pooled });
    return session;
  };
  const fake = (changeId: ChangeId) =>
    remember(changeId, idOf("session", `fixture-session-${++n}`), false);

  const pooledMains = async (changeId: ChangeId) =>
    (await (await pool()).listSessions({ changeId })).filter((s) => s.role === "main");

  const current = async (changeId: ChangeId) => {
    const main = mains.get(changeId);
    if (main?.pooled !== true) return main?.session;
    return (await pooledMains(changeId)).at(-1)?.id ?? main.session;
  };

  async function takeOver(changeId: ChangeId, inheritWait: boolean) {
    const main = mains.get(changeId);
    const from = await current(changeId);
    if (main?.pooled !== true || from === undefined) {
      return ok({ session: fake(changeId), replaced: from !== undefined });
    }
    const replaced = await (await pool()).replace(from, { inheritWait });
    if (!replaced.ok) return unavailable(replaced.error.message);
    remember(changeId, replaced.value.session, true);
    return ok(replaced.value);
  }

  async function replaceEnded(changeId: ChangeId) {
    const main = mains.get(changeId);
    if (main === undefined) return takeOver(changeId, true);
    const holder = main.pooled ? (await pooledMains(changeId)).at(-1) : undefined;
    if (holder !== undefined && isOver(holder)) return takeOver(changeId, true);
    return ok({ session: holder?.id ?? main.session, replaced: false });
  }

  return {
    usePool: (projectId) => void projects.add(projectId),
    clear() {
      projects.clear();
      mains.clear();
    },
    async open({ projectId, changeId }) {
      if (mains.has(changeId)) {
        const answer = await replaceEnded(changeId);
        return answer.ok ? ok(answer.value.session) : answer;
      }
      if (!projects.has(projectId)) return ok(fake(changeId));
      const opened = await (await pool()).open(openRequest(projectId, changeId));
      return opened.ok
        ? ok(remember(changeId, opened.value, true))
        : unavailable(opened.error.message);
    },
    current,
    replace: (changeId) => takeOver(changeId, false),
    replaceEnded,
    async interrupt(changeId) {
      const main = await current(changeId);
      if (mains.get(changeId)?.pooled !== true || main === undefined) return ok(undefined);
      const done = await (await pool()).interrupt(main);
      return done.ok ? ok(undefined) : unavailable(done.error.message);
    },
    async close(changeId) {
      if (mains.get(changeId)?.pooled !== true) return;
      const live = (await pooledMains(changeId)).filter((s) => !isOver(s));
      for (const s of live) await (await pool()).close(s.id);
    },
  };
}
