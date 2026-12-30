import { domainError, err, ok, parseId } from "@livespec/contracts";
import type { Resolver } from "@livespec/di";
import type {
  ShapingAgentPorts,
  ShapingStates,
  ShapingStateView,
  ShapingWrites,
} from "@livespec/mcp";
import type { RequestsService } from "@livespec/requests";
import { sqliteSessionRepository } from "@livespec/session-pool/server";
import { validateFindings, type Shaping, type ShapingSignals } from "@livespec/shapings";
import {
  IdGeneratorToken,
  InputQueueToken,
  LoggerToken,
  RequestsToken,
  ScoutsToken,
  SessionPoolToken,
  ShapingsToken,
  StoreToken,
} from "./tokens.ts";

const FINDING_PREFIX = "findings.0.";

/** What the Shaping tool rules decide on. */
export function shapingViewOf({ state }: Pick<Shaping, "state">): ShapingStateView {
  return { stage: state.stage, inReview: state.stage === "active" && state.review !== undefined };
}

/** The Shapings service seen by the agent tools; resolved at each call. */
function statesOf(r: Resolver): ShapingStates {
  return {
    read: async (id) => {
      const found = await r.resolve(ShapingsToken).get(id);
      return found.ok ? shapingViewOf(found.value) : undefined;
    },
  };
}

function writesOf(r: Resolver): ShapingWrites {
  return {
    findingIssues: (item) => {
      const checked = validateFindings([item]);
      if (checked.ok) return [];
      return checked.error.details.issues.map((issue) => ({
        path: issue.path.startsWith(FINDING_PREFIX)
          ? issue.path.slice(FINDING_PREFIX.length)
          : issue.path,
        message: issue.message,
      }));
    },
    recordFindings: async (id, items) => {
      const done = await r.resolve(ShapingsToken).recordFindings(id, items, "agent");
      return done.ok ? ok(undefined) : done;
    },
    submitBrief: async (id, brief) => {
      const done = await r.resolve(ShapingsToken).submitBrief(id, brief, "agent");
      if (!done.ok) return done;
      const { state, round } = done.value;
      if (state.stage !== "active" || state.review === undefined) {
        return err(domainError("review-unavailable", "the brief has no review request"));
      }
      return ok({ round, requestId: state.review.requestId });
    },
    recordProgress: async (id, text) => {
      const done = await r.resolve(ShapingsToken).recordProgress(id, text, "agent");
      return done.ok ? ok(undefined) : done;
    },
  };
}

function questionsOf(r: Resolver): ShapingAgentPorts["questions"] {
  return {
    ask: async (q) => {
      const opened = await r.resolve(RequestsToken).open({
        projectId: q.projectId,
        kind: "question",
        subject: { kind: "shaping", shapingId: q.shapingId },
        asker: q.asker,
        content: {
          ask: q.ask,
          whyNow: q.whyNow,
          evidence: q.evidence.map(({ kind, id, version }) => ({ kind, id, version })),
          options: q.options,
          ifNotAnswered: { blocking: false, onLater: q.onLater },
        },
      });
      return opened.ok ? ok({ requestId: opened.value.id }) : opened;
    },
  };
}

function scoutsOf(r: Resolver): ShapingAgentPorts["scouts"] {
  return {
    start: async (req) => {
      const caller = await sqliteSessionRepository(r.resolve(StoreToken)).find(req.caller);
      if (caller === undefined) {
        return err(domainError("session-not-found", `session ${req.caller} not found`));
      }
      const pool = r.resolve(SessionPoolToken);
      const taskId = `shaping:${req.shapingId}:scout:${r.resolve(IdGeneratorToken).next("session")}`;
      const opened = await pool.open({
        projectId: req.projectId,
        subject: { kind: "shaping", id: req.shapingId },
        role: "scout",
        cwd: caller.cwd,
        ...(caller.pack === null ? {} : { pack: caller.pack }),
        work: { kind: "scout" },
        taskId,
      });
      if (!opened.ok) return opened;
      const surveyed = await r.resolve(ScoutsToken).open({
        id: opened.value,
        taskId,
        projectId: req.projectId,
        subject: { kind: "shaping", shapingId: req.shapingId },
        dispatcher: req.caller,
        task: req.task,
      });
      if (!surveyed.ok) {
        const closed = await pool.close(opened.value);
        r.resolve(LoggerToken).warn("scout survey not opened; scout closed", {
          sessionId: opened.value,
          code: surveyed.error.code,
          closeCode: closed.ok ? "closed" : closed.error.code,
        });
        return surveyed;
      }
      const queued = await pool.enqueue(opened.value, {
        projectId: req.projectId,
        class: "instruction",
        text: req.task,
        idempotencyKey: `scout-task:${opened.value}`,
      });
      if (queued.ok) return ok({ sessionId: opened.value });
      const closed = await pool.close(opened.value);
      r.resolve(LoggerToken).warn("scout task not enqueued; scout closed", {
        sessionId: opened.value,
        code: queued.error.code,
        closeCode: closed.ok ? "closed" : closed.error.code,
      });
      return queued;
    },
  };
}

function acknowledgementsOf(r: Resolver): ShapingAgentPorts["acknowledgements"] {
  return {
    acknowledgeNext: async (s, line) => {
      const acked = await r.resolve(InputQueueToken).acknowledgeNext(s, line);
      return acked.ok ? ok({ inputId: acked.value.id }) : acked;
    },
  };
}

/** Replies of a session in a request's thread, as any agent stores them. */
export function repliesOf(r: Resolver): ShapingAgentPorts["replies"] {
  return {
    reply: async (by, request, text) => {
      const id = parseId("request", request);
      if (!id.ok) return err(domainError("request-not-found", "the request was not found"));
      const replied = await r.resolve(RequestsToken).reply(id.value, by, text);
      return replied.ok ? ok(undefined) : replied;
    },
  };
}

/** Binds the Shaping agent tool ports to the services; each service resolves at the call. */
export function shapingAgentPortsOf(r: Resolver): ShapingAgentPorts {
  return {
    states: statesOf(r),
    writes: writesOf(r),
    questions: questionsOf(r),
    scouts: scoutsOf(r),
    acknowledgements: acknowledgementsOf(r),
    replies: repliesOf(r),
  };
}

/** Shapings with a waiting request about them in the project. */
export function openRequestShapingSignals(
  requests: Pick<RequestsService, "listWaiting">,
): ShapingSignals {
  return {
    pending: async (projectId) => {
      const rows = await requests.listWaiting(projectId);
      return new Set(
        rows.flatMap((row) => (row.subject.kind === "shaping" ? [row.subject.shapingId] : [])),
      );
    },
  };
}
