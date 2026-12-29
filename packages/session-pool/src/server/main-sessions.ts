import {
  domainError,
  err,
  ok,
  type Async,
  type ChangeId,
  type ProjectId,
  type SessionId,
} from "@livespec/contracts";
import { isOver } from "../domain/session.ts";
import type { OpenSessionRequest, Replaced, SessionPool } from "./deps.ts";
import { createKeyedSerial } from "./serial.ts";

/** Structurally the `MainSessions` port of `@livespec/changes`. */
export type MainSessionsPort = {
  open(req: { projectId: ProjectId; changeId: ChangeId }): Async<SessionId, "unavailable">;
  current(id: ChangeId): Promise<SessionId | undefined>;
  replace(id: ChangeId): Async<Replaced, "unavailable">;
  replaceEnded(id: ChangeId): Async<Replaced, "unavailable">;
  interrupt(id: ChangeId): Async<void, "unavailable">;
  close(id: ChangeId): Promise<void>;
};

type RequestFor = (r: { changeId: ChangeId }) => Promise<OpenSessionRequest | undefined>;

type Pool = Pick<SessionPool, "open" | "replace" | "interrupt" | "close" | "listSessions">;

type Answer = Async<Replaced, "unavailable">;

const unavailable = (message: string) => err(domainError("unavailable", message));

/** Every main session of a change in the order they were stored; the last one holds the role. */
async function mainsOf(pool: Pool, id: ChangeId) {
  return (await pool.listSessions({ changeId: id })).filter((s) => s.role === "main");
}

const holderOf = async (pool: Pool, id: ChangeId) => (await mainsOf(pool, id)).at(-1);

/** `work`, with a rejection answered as `unavailable`. */
async function settled<T>(work: () => Async<T, "unavailable">): Async<T, "unavailable"> {
  try {
    return await work();
  } catch {
    return unavailable("the session pool failed");
  }
}

async function openFirst(
  pool: Pool,
  requestFor: RequestFor,
  changeId: ChangeId,
): Async<SessionId, "unavailable"> {
  const request = await requestFor({ changeId });
  if (request === undefined) return unavailable("no main session request for the change");
  const opened = await pool.open(request);
  return opened.ok ? ok(opened.value) : unavailable(opened.error.message);
}

async function takeOverFrom(pool: Pool, from: SessionId, inheritWait: boolean): Answer {
  const replaced = await pool.replace(from, { inheritWait });
  return replaced.ok ? ok(replaced.value) : unavailable(replaced.error.message);
}

/**
 * The replacements of one change, one after the other. A `replace` asked for while another runs
 * answers that one's session with `replaced: false`; it never joins a `replaceEnded`.
 */
function replacementsOf(pool: Pool, requestFor: RequestFor) {
  const chain = createKeyedSerial<ChangeId>();
  const asked = new Map<ChangeId, Answer>();

  async function ended(id: ChangeId): Answer {
    const holder = await holderOf(pool, id);
    if (holder === undefined) {
      const opened = await openFirst(pool, requestFor, id);
      return opened.ok ? ok({ session: opened.value, replaced: false }) : opened;
    }
    if (!isOver(holder.state)) return ok({ session: holder.id, replaced: false });
    return takeOverFrom(pool, holder.id, true);
  }

  async function byUser(id: ChangeId): Answer {
    const holder = await holderOf(pool, id);
    if (holder === undefined) return unavailable("the change has no main session");
    return takeOverFrom(pool, holder.id, false);
  }

  return {
    ended: (id: ChangeId) => chain.run(id, () => settled(() => ended(id))),
    async replace(id: ChangeId): Answer {
      const running = asked.get(id);
      if (running !== undefined) {
        const joined = await running;
        return joined.ok ? ok({ session: joined.value.session, replaced: false }) : joined;
      }
      const work = () => settled(() => byUser(id));
      const started = chain.run(id, work).finally(() => {
        asked.delete(id);
      });
      asked.set(id, started);
      return started;
    },
  };
}

/** The pool as the changes package's `MainSessions`; every failure answers `unavailable`. */
export function poolMainSessions(pool: Pool, requestFor: RequestFor): MainSessionsPort {
  const replacements = replacementsOf(pool, requestFor);
  return {
    async open({ changeId }) {
      const answer = await replacements.ended(changeId);
      return answer.ok ? ok(answer.value.session) : answer;
    },
    current: async (id) => (await holderOf(pool, id))?.id,
    replace: (id) => replacements.replace(id),
    replaceEnded: (id) => replacements.ended(id),
    interrupt: (id) =>
      settled(async () => {
        const holder = await holderOf(pool, id);
        if (holder === undefined) return unavailable("the change has no main session");
        const done = await pool.interrupt(holder.id);
        return done.ok ? ok(undefined) : unavailable(done.error.message);
      }),
    async close(id) {
      const live = (await mainsOf(pool, id)).filter((s) => !isOver(s.state));
      await Promise.all(live.map((s) => pool.close(s.id)));
    },
  };
}
