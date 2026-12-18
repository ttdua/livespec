import { ok } from "@livespec/contracts";
import type { Resolver } from "@livespec/di";
import type { ScoutAgentPorts } from "@livespec/mcp";
import type {
  ParentSessions,
  ResultInputs,
  ScoutsService,
  ScoutTaskSessions,
  SurveySubject,
} from "@livespec/scouts";
import type { SessionRepository, SessionSubject } from "@livespec/session-pool";
import { sqliteSessionRepository } from "@livespec/session-pool/server";
import { InputQueueToken, ScoutsToken, SessionPoolToken, StoreToken } from "./tokens.ts";

/** The pool's subject of a survey subject. */
export function poolSubjectOf(subject: SurveySubject): SessionSubject {
  return subject.kind === "shaping"
    ? { kind: "shaping", id: subject.shapingId }
    : { kind: "change", id: subject.changeId };
}

/** Pool sessions of a scout task; the repository is read at each call. */
export function scoutSessionsOf(
  repo: () => SessionRepository,
  close: ScoutTaskSessions["close"],
): ScoutTaskSessions {
  return {
    ofTask: async ({ taskId, subject }) =>
      (await repo().listBySubject(poolSubjectOf(subject)))
        .filter((s) => s.taskId === taskId)
        .map((s) => ({ id: s.id, state: s.state })),
    close,
  };
}

/** The dispatcher's role sessions on the subject, latest generation first (see `ParentSessions`). */
export function parentSessionsOf(repo: () => SessionRepository): ParentSessions {
  return {
    latestOfRole: async (dispatcher, subject) => {
      const rows = await repo().listBySubject(poolSubjectOf(subject));
      const role = rows.find((s) => s.id === dispatcher)?.role;
      if (role === undefined) return undefined;
      const latest = rows
        .filter((s) => s.role === role)
        .toSorted(
          (a, b) =>
            (b.generation ?? 0) - (a.generation ?? 0) ||
            b.createdAt.getTime() - a.createdAt.getTime() ||
            (a.id < b.id ? 1 : a.id > b.id ? -1 : 0),
        )[0];
      return latest === undefined ? undefined : { id: latest.id, state: latest.state };
    },
  };
}

/** Result Inputs enter the queue as `signal`; a failed enqueue throws so the outbox retries. */
export function resultInputsOf(r: Resolver): ResultInputs {
  return {
    enqueue: async (i) => {
      const queued = await r.resolve(InputQueueToken).enqueue({ ...i, class: "signal" });
      if (!queued.ok) throw new Error(`result input not enqueued: ${queued.error.code}`);
    },
  };
}

/** The scouts service's pool-facing ports, all resolved at call time. */
export function scoutPortsOf(r: Resolver): {
  sessions: ScoutTaskSessions;
  parents: ParentSessions;
  inputs: ResultInputs;
} {
  const repo = () => sqliteSessionRepository(r.resolve(StoreToken));
  return {
    // The pool only fails a close with `session-not-found`, which counts as done.
    sessions: scoutSessionsOf(repo, async (id) => {
      await r.resolve(SessionPoolToken).close(id);
    }),
    parents: parentSessionsOf(repo),
    inputs: resultInputsOf(r),
  };
}

/** The scout tool ports over the scouts service, resolved at each call. */
export function scoutAgentPortsOf(r: Resolver): ScoutAgentPorts {
  const service = (): ScoutsService => r.resolve(ScoutsToken);
  return {
    surveys: {
      stateOf: async (taskId) => (await service().byTask(taskId))?.state.kind,
      record: async (taskId, items) => {
        const done = await service().recordFindings(taskId, items);
        return done;
      },
      submit: async (taskId, result) => {
        const done = await service().submit(taskId, result);
        if (!done.ok) return done;
        return ok({ surveyId: done.value.id, findings: done.value.findings.length });
      },
    },
  };
}
