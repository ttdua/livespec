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

/** The reads and commands of the request dialog. */
export type RequestViewsService = Readonly<{
  view(id: RequestId): Promise<RequestDialogView | undefined>;
  /** The dialog item: the ask as title, the live version, no body. */
  item(id: RequestId): Promise<ItemView | null>;
  version(id: RequestId): Promise<string | null>;
  discussion(id: RequestId): Promise<DiscussionView | undefined>;
  /** Answers or requests changes, then returns the request as it is now. */
  answer(data: AnswerFormData): Async<RequestDialogView, RequestErrorCode>;
  /** Stores a message of the user, then returns the discussion. */
  discuss(data: DiscussionFormData): Async<DiscussionView, RequestErrorCode>;
}>;

type Deps = Readonly<{
  requests: Pick<RequestsService, "get">;
  answers: Pick<UserAnswers, "answer" | "requestChanges" | "discuss">;
}>;

const missing = (id: string) =>
  domainError("request-not-found", `request ${id} not found`, { requestId: id });

async function load(deps: Deps, id: RequestId): Promise<RequestView | undefined> {
  const found = await deps.requests.get(id);
  return found.ok ? found.value : undefined;
}

function itemOf(r: RequestView): ItemView {
  return {
    ref: { kind: "request", id: r.id },
    title: plainText(r.content.ask),
    version: requestVersion(r, digestOf),
    related: {},
    body: null,
  };
}

function send(deps: Deps, id: RequestId, choice: Choice, data: AnswerFormData) {
  const { notes, contentVersion, comments } = data;
  const input = { notes, contentVersion, ...(comments === undefined ? {} : { comments }) };
  if (choice.kind === "changes") return deps.answers.requestChanges(id, input);
  return deps.answers.answer(
    id,
    choice.kind === "own"
      ? { ...input, optionId: "own", ownAnswer: data.ownAnswer }
      : { ...input, optionId: choice.id },
  );
}

function reads(deps: Deps) {
  return {
    async view(id: RequestId) {
      const r = await load(deps, id);
      return r === undefined ? undefined : requestDialogView(r, digestOf);
    },
    async item(id: RequestId) {
      const r = await load(deps, id);
      return r === undefined ? null : itemOf(r);
    },
    async version(id: RequestId) {
      const r = await load(deps, id);
      return r === undefined ? null : requestVersion(r, digestOf);
    },
    async discussion(id: RequestId) {
      const r = await load(deps, id);
      return r === undefined ? undefined : discussionView(r);
    },
  };
}

/** Why a choice that does not parse is refused; a request that does not exist comes first. */
async function refusedChoice(
  deps: Deps,
  id: RequestId,
): Promise<DomainError<"request-not-found" | "invalid-answer">> {
  return (await load(deps, id)) === undefined
    ? missing(id)
    : domainError("invalid-answer", "an option is required");
}

export function createRequestViews(deps: Deps): RequestViewsService {
  const read = reads(deps);
  return {
    ...read,
    async answer(data) {
      const id = parseId("request", data.id);
      if (!id.ok) return err(missing(data.id));
      const choice = parseChoice(data.choice);
      if (choice === undefined) return err(await refusedChoice(deps, id.value));
      const sent = await send(deps, id.value, choice, data);
      if (!sent.ok) return sent;
      const view = await read.view(id.value);
      return view === undefined ? err(missing(data.id)) : ok(view);
    },
    async discuss(data) {
      const id = parseId("request", data.id);
      if (!id.ok) return err(missing(data.id));
      const sent = await deps.answers.discuss(id.value, data.text);
      if (!sent.ok) return sent;
      const discussion = await read.discussion(id.value);
      return discussion === undefined ? err(missing(data.id)) : ok(discussion);
    },
  };
}
