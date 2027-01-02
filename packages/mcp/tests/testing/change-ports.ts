import { domainError, err, ok, type ChangeId, type SessionId } from "@livespec/contracts";
import { formatReference } from "@livespec/references";
import type {
  ChangeCaller,
  ChangeDocumentFields,
  DeltaOperationArg,
  GateArg,
  MainAgentPorts,
  MovedTo,
  PlannedUnitArg,
  PlanWritten,
  ProgressMark,
  QuestionContent,
} from "../../src/change-ports.ts";
import type { ChangeToolState } from "../../src/domain/change-tools.ts";
import type { PortError } from "../../src/shaping-ports.ts";

export type ChangePortName =
  | "document"
  | "delta"
  | "plan"
  | "gate"
  | "next"
  | "back"
  | "question"
  | "ack"
  | "handBack"
  | "progress"
  | "reply";

type BackRequest = Parameters<MainAgentPorts["moves"]["back"]>[1];
type BackAnswer = { result: "stuck-raised"; requestId: string } | MovedTo;

export type InMemoryMainAgentPorts = MainAgentPorts & {
  setState(id: ChangeId, state: ChangeToolState): void;
  readonly calls: {
    documents: { by: ChangeCaller; fields: ChangeDocumentFields }[];
    deltas: { by: ChangeCaller; ops: readonly DeltaOperationArg[] }[];
    plans: { by: ChangeCaller; units: readonly PlannedUnitArg[] }[];
    gates: { by: ChangeCaller; gate: GateArg }[];
    moves: { by: ChangeCaller; back?: BackRequest }[];
    questions: { by: ChangeCaller; question: QuestionContent }[];
    acks: { by: ChangeCaller; line: string }[];
    handBacks: { by: ChangeCaller; message: string; reason: string }[];
    progress: { by: ChangeCaller; text: string; mark: ProgressMark }[];
    replies: { by: SessionId; request: string; text: string }[];
  };
  refuseNext(port: ChangePortName, error: PortError): void;
  /** The next plan write answers `written` over the answer derived from its units. */
  answerNextPlan(written: Partial<PlanWritten>): void;
  /** The next return answers `answer` instead of moving. */
  answerNextReturn(answer: BackAnswer): void;
  /** The next delta edit refuses the operation at `index` and applies the others. */
  refuseOperation(index: number, error: PortError): void;
};

/** Mirrors the changes rule: at least one field, none blank. */
function documentRefusal(fields: ChangeDocumentFields): PortError | undefined {
  const texts = Object.values(fields);
  if (texts.length > 0 && texts.every((t) => t.trim() !== "")) return undefined;
  return domainError("invalid-document", "a document write needs non-blank fields");
}

const draftReference = (id: string, version: number) =>
  formatReference({ kind: "document", id, version });

const planWritten = (units: readonly PlannedUnitArg[], id: string): PlanWritten => ({
  units: units.map(({ name, tags, buildMode }) => ({
    name,
    tags: tags ?? [],
    buildMode: buildMode ?? "inline",
    proposedBy: buildMode === undefined ? "rules" : "main-agent",
    baseRun: { state: "running" },
  })),
  gaps: [],
  messageFollows: true,
  reference: draftReference(`unit-plan:${id}`, 1),
});

export function createInMemoryMainAgentPorts(): InMemoryMainAgentPorts {
  const states = new Map<ChangeId, ChangeToolState>();
  const refusals = new Map<ChangePortName, PortError>();
  const operationRefusals = new Map<number, PortError>();
  const calls: InMemoryMainAgentPorts["calls"] = {
    documents: [],
    deltas: [],
    plans: [],
    gates: [],
    moves: [],
    questions: [],
    acks: [],
    handBacks: [],
    progress: [],
    replies: [],
  };
  let nextPlan: Partial<PlanWritten> = {};
  let nextReturn: BackAnswer | undefined;
  const run = <T>(port: ChangePortName, record: () => T, rule?: PortError) => {
    const next = refusals.get(port) ?? rule;
    refusals.delete(port);
    return next === undefined ? ok(record()) : err(next);
  };
  return {
    calls,
    setState: (id, state) => void states.set(id, state),
    refuseNext: (port, error) => void refusals.set(port, error),
    refuseOperation: (index, error) => void operationRefusals.set(index, error),
    answerNextPlan: (written) => void (nextPlan = written),
    answerNextReturn: (answer) => void (nextReturn = answer),
    plans: {
      async write(by, units) {
        return run("plan", () => {
          calls.plans.push({ by, units });
          const written = { ...planWritten(units, by.changeId), ...nextPlan };
          nextPlan = {};
          return written;
        });
      },
    },
    moves: {
      async next(by) {
        return run("next", (): MovedTo => {
          calls.moves.push({ by });
          return { result: "moved", phase: "build", kind: "build", iteration: 1 };
        });
      },
      async back(by, request) {
        return run("back", (): BackAnswer => {
          calls.moves.push({ by, back: request });
          const answer = nextReturn;
          nextReturn = undefined;
          return answer ?? { result: "moved", phase: request.phase, kind: "specify", iteration: 2 };
        });
      },
    },
    states: { read: async (id) => states.get(id) },
    drafts: {
      async writeDocument(by, fields) {
        return run(
          "document",
          () => {
            calls.documents.push({ by, fields });
            return {
              reference: draftReference(`change-document:${by.changeId}`, calls.documents.length),
            };
          },
          documentRefusal(fields),
        );
      },
      async editDelta(by, ops) {
        return run("delta", () => {
          calls.deltas.push({ by, ops });
          const refused = [...operationRefusals].map(([index, e]) => ({
            index,
            code: e.code,
            message: e.message,
          }));
          const applied = ops.flatMap((op, index) =>
            operationRefusals.has(index)
              ? []
              : [{ index, item: op.op === "add" ? `d-${index + 1}` : op.item }],
          );
          operationRefusals.clear();
          return {
            applied,
            refused,
            ...(applied.length === 0
              ? {}
              : { reference: draftReference(`spec-delta:${by.changeId}`, calls.deltas.length) }),
          };
        });
      },
    },
    requests: {
      async gate(by, gate) {
        return run("gate", () => {
          calls.gates.push({ by, gate });
          return { requestId: "rq-gate", round: calls.gates.length };
        });
      },
      async question(by, question) {
        return run("question", () => {
          calls.questions.push({ by, question });
          return { requestId: `rq-q${calls.questions.length}` };
        });
      },
    },
    messages: {
      async acknowledge(by, line) {
        return run("ack", () => {
          calls.acks.push({ by, line });
          return { inputId: `in-${calls.acks.length}`, messageId: `msg-${calls.acks.length}` };
        });
      },
      async handBack(by, message, reason) {
        return run("handBack", () => void calls.handBacks.push({ by, message, reason }));
      },
      async progress(by, entry) {
        return run("progress", () => void calls.progress.push({ by, ...entry }));
      },
    },
    replies: {
      async reply(by, request, text) {
        return run("reply", () => void calls.replies.push({ by, request, text }));
      },
    },
  };
}
