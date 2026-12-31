import { domainError, err, idOf, ok, type SessionId, type ShapingId } from "@livespec/contracts";
import type {
  BriefInput,
  FindingInput,
  PortError,
  PortIssue,
  QuestionInput,
  ScoutStart,
  ShapingAgentPorts,
  ShapingStateView,
} from "../../src/shaping-ports.ts";

export type ShapingPortName =
  "findings" | "brief" | "progress" | "question" | "scout" | "ack" | "reply";

export type InMemoryShapingAgentPorts = ShapingAgentPorts & {
  setState(id: ShapingId, view: ShapingStateView): void;
  readonly calls: {
    findings: FindingInput[][];
    briefs: BriefInput[];
    progress: string[];
    questions: QuestionInput[];
    scouts: ScoutStart[];
    /** Surveys opened by a scout start, before its task is enqueued. */
    surveys: { sessionId: SessionId; dispatcher: SessionId; task: string }[];
    /** Tasks enqueued as instructions to started scouts. */
    tasks: { sessionId: SessionId; task: string }[];
    closedScouts: SessionId[];
    acks: { session: SessionId; line: string }[];
    replies: { by: SessionId; request: string; text: string }[];
  };
  refuseNext(port: ShapingPortName, error: PortError): void;
  /** The next scout start fails to open its survey: the scout is closed and no task is enqueued. */
  failSurvey(code: string): void;
};

const blank = (s: string) => s.trim() === "";

/** Mirrors the Shapings finding rule: a claim must not be blank. */
function findingIssues(item: FindingInput): readonly PortIssue[] {
  return blank(item.claim) ? [{ path: "claim", message: "must not be blank" }] : [];
}

/** Mirrors the Shapings brief rule: a no-change reason is required when nothing is proposed. */
function briefRefusal(brief: BriefInput): PortError | undefined {
  const empty = brief.changes.length === 0 && brief.amendments.length === 0;
  if (!empty || (brief.noChangeReason !== undefined && !blank(brief.noChangeReason))) {
    return undefined;
  }
  const issue = {
    path: "noChangeReason",
    message: "is required when the brief proposes no change",
  };
  return domainError("invalid-brief", "the brief is invalid", { issues: [issue] });
}

/** Mirrors the requests rule: at most one recommended option. */
function questionRefusal(q: QuestionInput): PortError | undefined {
  if (q.options.filter((o) => o.recommended).length <= 1) return undefined;
  return domainError("incomplete-request", "request is incomplete", { missing: ["options"] });
}

/** Mirrors the Input queue rule: an acknowledgement line must not be blank. */
function ackRefusal(line: string): PortError | undefined {
  return blank(line) ? domainError("invalid-input", "line must not be blank") : undefined;
}

export function createInMemoryShapingAgentPorts(): InMemoryShapingAgentPorts {
  const states = new Map<ShapingId, ShapingStateView>();
  const refusals = new Map<ShapingPortName, PortError>();
  const calls: InMemoryShapingAgentPorts["calls"] = {
    findings: [],
    briefs: [],
    progress: [],
    questions: [],
    scouts: [],
    surveys: [],
    tasks: [],
    closedScouts: [],
    acks: [],
    replies: [],
  };
  let surveyFailure: string | undefined;
  const refused = (port: ShapingPortName, rule?: PortError) => {
    const next = refusals.get(port);
    refusals.delete(port);
    return next ?? rule;
  };
  return {
    calls,
    setState: (id, view) => void states.set(id, view),
    refuseNext: (port, error) => void refusals.set(port, error),
    failSurvey: (code) => void (surveyFailure = code),
    states: { read: async (id) => states.get(id) },
    writes: {
      findingIssues,
      async recordFindings(_id, items) {
        const e = refused("findings");
        if (e !== undefined) return err(e);
        calls.findings.push([...items]);
        return ok(undefined);
      },
      async submitBrief(_id, brief) {
        const e = refused("brief", briefRefusal(brief));
        if (e !== undefined) return err(e);
        calls.briefs.push(brief);
        return ok({ round: calls.briefs.length, requestId: `rq-${calls.briefs.length}` });
      },
      async recordProgress(_id, text) {
        const e = refused("progress");
        if (e !== undefined) return err(e);
        calls.progress.push(text);
        return ok(undefined);
      },
    },
    questions: {
      async ask(q) {
        const e = refused("question", questionRefusal(q));
        if (e !== undefined) return err(e);
        calls.questions.push(q);
        return ok({ requestId: `rq-q${calls.questions.length}` });
      },
    },
    scouts: {
      async start(r) {
        const e = refused("scout");
        if (e !== undefined) return err(e);
        calls.scouts.push(r);
        const sessionId = idOf("session", `scout-${calls.scouts.length}`);
        if (surveyFailure !== undefined) {
          const code = surveyFailure;
          surveyFailure = undefined;
          calls.closedScouts.push(sessionId);
          return err(domainError(code, "the survey could not be opened"));
        }
        calls.surveys.push({ sessionId, dispatcher: r.caller, task: r.task });
        calls.tasks.push({ sessionId, task: r.task });
        return ok({ sessionId });
      },
    },
    acknowledgements: {
      async acknowledgeNext(session, line) {
        const e = refused("ack", ackRefusal(line));
        if (e !== undefined) return err(e);
        calls.acks.push({ session, line });
        return ok({ inputId: `in-${calls.acks.length}` });
      },
    },
    replies: {
      async reply(by, request, text) {
        const e = refused("reply");
        if (e !== undefined) return err(e);
        calls.replies.push({ by, request, text });
        return ok(undefined);
      },
    },
  };
}
