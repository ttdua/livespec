import {
  domainError,
  err,
  ok,
  parseId,
  type Async,
  type DomainError,
  type RequestId,
} from "@livespec/contracts";
import type { RequestErrorCode, RequestsService, RequestView } from "@livespec/requests";
import type { UserAnswers } from "@livespec/requests/user";
import type { ItemView } from "#lib/features/dialogs/domain.ts";
import { plainText } from "#lib/features/references/domain.ts";
import { digestOf } from "#lib/server/digest.ts";
import {
  discussionView,
  parseChoice,
  requestDialogView,
  requestVersion,
  type Choice,
  type DiscussionView,
  type RequestDialogView,
} from "../domain.ts";
import type { AnswerFormData } from "../schemas/answer.schema.ts";
import type { DiscussionFormData } from "../schemas/discussion.schema.ts";
import type { RequestProgress } from "./run-progress.ts";

/** The reads and commands of the request dialog. */
export type RequestViewsService = Readonly<{
  view(id: RequestId): Promise<RequestDialogView | undefined>;
  /** The dialog item: the ask as title, the live version, no body. */
  item(id: RequestId): Promise<ItemView | null>;
  version(id: RequestId): Promise<string | null>;
  discussion(id: RequestId): Promise<DiscussionView | undefined>;
  /** Answers or requests changes; returns the project of the request. */
  answer(data: AnswerFormData): Async<{ projectId: string }, RequestErrorCode>;
  /** Stores a message of the user. */
  discuss(data: DiscussionFormData): Async<void, RequestErrorCode>;
}>;

type Deps = Readonly<{
  requests: Pick<RequestsService, "get">;
  answers: Pick<UserAnswers, "answer" | "requestChanges" | "discuss">;
  progressOf: RequestProgress;
}>;

const missing = (id: string) =>
  domainError("request-not-found", `request ${id} not found`, { requestId: id });

async function load(deps: Deps, id: RequestId): Promise<RequestView | undefined> {
  const found = await deps.requests.get(id);
  return found.ok ? found.value : undefined;
}

function itemOf(r: RequestView, progress: string): ItemView {
  return {
    ref: { kind: "request", id: r.id },
    title: plainText(r.content.ask),
    version: requestVersion(r, digestOf, progress),
    itemVersion: r.version,
    related: {},
    body: null,
  };
}

/** The proposal of `text` for an answer: none for `""`, `undefined` when it is no JSON. */
function proposalOf(text: string): Readonly<{ proposal?: unknown }> | undefined {
  if (text === "") return {};
  try {
    return { proposal: JSON.parse(text) };
  } catch {
    return undefined;
  }
}

async function send(deps: Deps, id: RequestId, choice: Choice, data: AnswerFormData) {
  const { notes, contentVersion, comments } = data;
  const input = { notes, contentVersion, ...(comments === undefined ? {} : { comments }) };
  if (choice.kind === "changes") return deps.answers.requestChanges(id, input);
  const proposed = proposalOf(data.proposal);
  if (proposed === undefined) {
    const details = { reason: "proposal" };
    return err(await refusedAnswer(deps, id, "the proposal is not JSON", details));
  }
  const answered = { ...input, ...proposed };
  return deps.answers.answer(
    id,
    choice.kind === "own"
      ? { ...answered, optionId: "own", ownAnswer: data.ownAnswer }
      : { ...answered, optionId: choice.id },
  );
}

function reads(deps: Deps) {
  return {
    async view(id: RequestId) {
      const r = await load(deps, id);
      if (r === undefined) return undefined;
      return requestDialogView(r, digestOf, await deps.progressOf(r));
    },
    async item(id: RequestId) {
      const r = await load(deps, id);
      return r === undefined ? null : itemOf(r, await deps.progressOf(r));
    },
    async version(id: RequestId) {
      const r = await load(deps, id);
      return r === undefined ? null : requestVersion(r, digestOf, await deps.progressOf(r));
    },
    async discussion(id: RequestId) {
      const r = await load(deps, id);
      return r === undefined ? undefined : discussionView(r);
    },
  };
}

/** A refused approval of a gate, with the kind of the request, which its text depends on. */
async function withKind(
  deps: Deps,
  id: RequestId,
  error: DomainError<RequestErrorCode>,
): Promise<DomainError<RequestErrorCode>> {
  if (error.code !== "gate-conditions-unmet") return error;
  const kind = (await load(deps, id))?.kind;
  return domainError(error.code, error.message, { ...error.details, kind });
}

/** Why an answer that cannot be read is refused; a request that does not exist comes first. */
async function refusedAnswer(
  deps: Deps,
  id: RequestId,
  problem: string,
  details?: Readonly<Record<string, unknown>>,
): Promise<DomainError<"request-not-found" | "invalid-answer">> {
  return (await load(deps, id)) === undefined
    ? missing(id)
    : domainError("invalid-answer", problem, details);
}

export function createRequestViews(deps: Deps): RequestViewsService {
  return {
    ...reads(deps),
    async answer(data) {
      const id = parseId("request", data.id);
      if (!id.ok) return err(missing(data.id));
      const choice = parseChoice(data.choice);
      if (choice === undefined) {
        return err(await refusedAnswer(deps, id.value, "an option is required"));
      }
      const sent = await send(deps, id.value, choice, data);
      if (sent.ok) return ok({ projectId: sent.value.projectId });
      return err(await withKind(deps, id.value, sent.error));
    },
    async discuss(data) {
      const id = parseId("request", data.id);
      if (!id.ok) return err(missing(data.id));
      const sent = await deps.answers.discuss(id.value, data.text);
      return sent.ok ? ok(undefined) : sent;
    },
  };
}
