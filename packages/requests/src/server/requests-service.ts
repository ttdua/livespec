import type {
  Async,
  ChangeId,
  ProjectId,
  RequestId,
  SessionId,
  Span,
  SpanAttributes,
} from "@livespec/contracts";
import { traced } from "@livespec/contracts/app";
import type { Reviser } from "../domain/rounds.ts";
import type {
  GateState,
  Request,
  RequestErrorCode,
  RequestOrigin,
  ThreadMessage,
} from "../domain/request.ts";
import * as commands from "./commands.ts";
import type { RequestsServiceDeps } from "./deps.ts";
import type { ItemRef } from "./ports.ts";
import * as queries from "./queries.ts";
import * as reads from "./reads.ts";
import type { RequestRow, RequestView } from "./reads.ts";

export type StuckAnswer = "allowing" | "not-allowing" | "pending";

export type IterationStuck = Readonly<{
  projectId: ProjectId;
  changeId: ChangeId;
  /** The change's current version, cited as evidence. */
  changeVersion: number;
  origin: RequestOrigin;
  iterations: number;
  reason: string;
}>;

/** The newest Stuck request of the change-iterations cap and how it was answered. */
export type IterationStuckState = Readonly<{ id: RequestId; answer: StuckAnswer }>;

export type OpenBlocking = Readonly<{ requestId: RequestId; ask: string }>;

/** Every request command but the user's answers, which live in `@livespec/requests/user`. */
export type RequestsService = {
  open(raw: unknown): Async<Request, RequestErrorCode>;
  revise(id: RequestId, raw: unknown, by: Reviser): Async<Request, RequestErrorCode>;
  reply(id: RequestId, sessionId: SessionId, text: string): Async<ThreadMessage, RequestErrorCode>;
  withdraw(id: RequestId, reason: string): Async<Request, RequestErrorCode>;
  withdrawOpenOf(changeId: ChangeId, reason: string): Promise<number>;
  get(id: RequestId): Async<RequestView, "request-not-found">;
  listWaiting(projectId: ProjectId): Promise<readonly RequestRow[]>;
  listByItem(projectId: ProjectId, ref: ItemRef): Promise<readonly RequestRow[]>;
  gateApproved(changeId: ChangeId, phaseId: string, iteration: number): Promise<boolean>;
  gateRequested(changeId: ChangeId, phaseId: string, iteration: number): Promise<boolean>;
  gateState(changeId: ChangeId, phaseId: string, iteration: number): Promise<GateState>;
  stuckAnswer(changeId: ChangeId, id: RequestId): Promise<StuckAnswer>;
  /** The newest Stuck request of the iterations cap for that count; `undefined` when none was raised. */
  iterationStuck(changeId: ChangeId, iterations: number): Promise<IterationStuckState | undefined>;
  openBlockingByChange(
    projectId: ProjectId,
  ): Promise<ReadonlyMap<ChangeId, readonly OpenBlocking[]>>;
};

/** The narrow view the changes adapters take. */
export type RequestQueries = Pick<
  RequestsService,
  "gateApproved" | "gateRequested" | "stuckAnswer" | "iterationStuck" | "openBlockingByChange"
>;

type Run<V, C extends string> = (span: Span) => Async<V, C>;

const commandOf =
  (deps: RequestsServiceDeps) =>
  <V, C extends string>(name: string, attributes: SpanAttributes, run: Run<V, C>) =>
    traced(deps.tracer, `requests.${name}`, attributes, run);

const readOf =
  (deps: RequestsServiceDeps) =>
  <T>(name: string, attributes: SpanAttributes, run: (span: Span) => Promise<T>) =>
    deps.tracer.span(`requests.${name}`, run, attributes);

function commandsOf(deps: RequestsServiceDeps) {
  const command = commandOf(deps);
  const read = readOf(deps);
  return {
    open: (raw: unknown) => command("open", {}, (s) => commands.open(deps, s, raw)),
    revise: (id: RequestId, raw: unknown, by: Reviser) =>
      command("revise", { "request.id": id }, (s) => commands.revise(deps, s, id, raw, by)),
    reply: (id: RequestId, sessionId: SessionId, text: string) =>
      command("reply", { "request.id": id }, (s) => commands.reply(deps, s, id, sessionId, text)),
    withdraw: (id: RequestId, reason: string) =>
      command("withdraw", { "request.id": id }, (s) => commands.withdraw(deps, s, id, reason)),
    withdrawOpenOf: (changeId: ChangeId, reason: string) =>
      read("withdrawOpenOf", { "change.id": changeId }, (s) =>
        commands.withdrawOpenOf(deps, s, changeId, reason),
      ),
  };
}

function readsOf(deps: RequestsServiceDeps) {
  const read = readOf(deps);
  return {
    get: (id: RequestId) =>
      commandOf(deps)("get", { "request.id": id }, (s) => reads.getRequest(deps, s, id)),
    listWaiting: (projectId: ProjectId) =>
      read("listWaiting", { "project.id": projectId }, () => reads.listWaiting(deps, projectId)),
    listByItem: (projectId: ProjectId, ref: ItemRef) =>
      read("listByItem", { "project.id": projectId }, () => reads.listByItem(deps, projectId, ref)),
  };
}

function queriesOf(deps: RequestsServiceDeps): RequestQueries & Pick<RequestsService, "gateState"> {
  const read = readOf(deps);
  return {
    gateApproved: (changeId, phaseId, iteration) =>
      read("gateApproved", { "change.id": changeId }, () =>
        queries.gateApproved(deps, changeId, phaseId, iteration),
      ),
    gateRequested: (changeId, phaseId, iteration) =>
      read("gateRequested", { "change.id": changeId }, () =>
        queries.gateRequested(deps, changeId, phaseId, iteration),
      ),
    gateState: (changeId, phaseId, iteration) =>
      read("gateState", { "change.id": changeId }, () =>
        queries.gateState(deps, changeId, phaseId, iteration),
      ),
    stuckAnswer: (changeId, id) =>
      read("stuckAnswer", { "change.id": changeId, "request.id": id }, () =>
        queries.stuckAnswer(deps, changeId, id),
      ),
    iterationStuck: (changeId, iterations) =>
      read("iterationStuck", { "change.id": changeId }, () =>
        queries.iterationStuck(deps, changeId, iterations),
      ),
    openBlockingByChange: (projectId) =>
      read("openBlockingByChange", { "project.id": projectId }, () =>
        queries.openBlockingByChange(deps, projectId),
      ),
  };
}

export function createRequestsService(deps: RequestsServiceDeps): RequestsService {
  return { ...commandsOf(deps), ...readsOf(deps), ...queriesOf(deps) };
}
