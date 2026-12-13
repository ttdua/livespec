import {
  domainError,
  err,
  ok,
  type Async,
  type ChangeId,
  type ProjectId,
  type SessionId,
} from "@livespec/contracts";
import type { OpenSessionRequest, SessionPool } from "./deps.ts";

/** Structurally the `MainSessions` port of `@livespec/changes`. */
export type MainSessionsPort = {
  open(req: {
    projectId: ProjectId;
    changeId: ChangeId;
    generation: number;
  }): Async<SessionId, "unavailable">;
  replace(req: {
    changeId: ChangeId;
    from: SessionId;
    generation: number;
  }): Async<SessionId, "unavailable">;
  interrupt(session: SessionId): Async<void, "unavailable">;
  close(session: SessionId): Promise<void>;
};

type RequestFor = (r: {
  projectId: ProjectId;
  changeId: ChangeId;
  generation: number;
}) => Promise<OpenSessionRequest | undefined>;

const unavailable = (message: string) => err(domainError("unavailable", message));

/** The pool as the changes package's `MainSessions`; every failure answers `unavailable`. */
export function poolMainSessions(pool: SessionPool, requestFor: RequestFor): MainSessionsPort {
  return {
    async open(r) {
      const request = await requestFor(r);
      if (request === undefined) return unavailable("no main session request for the change");
      const opened = await pool.open(request);
      return opened.ok ? ok(opened.value) : unavailable(opened.error.message);
    },
    async replace(r) {
      const replaced = await pool.replace(r.from, r.generation);
      return replaced.ok ? ok(replaced.value) : unavailable(replaced.error.message);
    },
    async interrupt(session) {
      const done = await pool.interrupt(session);
      return done.ok ? ok(undefined) : unavailable(done.error.message);
    },
    async close(session) {
      await pool.close(session);
    },
  };
}
