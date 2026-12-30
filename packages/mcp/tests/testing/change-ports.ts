import { domainError, err, ok, type ChangeId, type SessionId } from "@livespec/contracts";
import { formatReference } from "@livespec/references";
import type {
  ChangeCaller,
  ChangeDocumentFields,
  DeltaOperationArg,
  GateArg,
  MainAgentPorts,
  ProgressMark,
  QuestionContent,
} from "../../src/change-ports.ts";
import type { ChangeToolState } from "../../src/domain/change-tools.ts";
import type { PortError } from "../../src/shaping-ports.ts";

export type ChangePortName =
  "document" | "delta" | "gate" | "question" | "ack" | "handBack" | "progress" | "reply";

export type InMemoryMainAgentPorts = MainAgentPorts & {
  setState(id: ChangeId, state: ChangeToolState): void;
  readonly calls: {
    documents: { by: ChangeCaller; fields: ChangeDocumentFields }[];
    deltas: { by: ChangeCaller; ops: readonly DeltaOperationArg[] }[];
    gates: { by: ChangeCaller; gate: GateArg }[];
    questions: { by: ChangeCaller; question: QuestionContent }[];
    acks: { by: ChangeCaller; line: string }[];
    handBacks: { by: ChangeCaller; message: string; reason: string }[];
    progress: { by: ChangeCaller; text: string; mark: ProgressMark }[];
    replies: { by: SessionId; request: string; text: string }[];
  };
  refuseNext(port: ChangePortName, error: PortError): void;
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

export function createInMemoryMainAgentPorts(): InMemoryMainAgentPorts {
  const states = new Map<ChangeId, ChangeToolState>();
  const refusals = new Map<ChangePortName, PortError>();
  const operationRefusals = new Map<number, PortError>();
  const calls: InMemoryMainAgentPorts["calls"] = {
    documents: [],
    deltas: [],
    gates: [],
    questions: [],
    acks: [],
    handBacks: [],
    progress: [],
    replies: [],
  };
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
