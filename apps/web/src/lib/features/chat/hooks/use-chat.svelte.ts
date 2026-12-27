import { resolveForgeItem, resolveRef } from "#lib/features/references/index.ts";
import { coalesced } from "../domain/coalesced.ts";
import { createVersionFollower, type VersionChange } from "../domain/version-follower.ts";
import { refreshableRefs, shownForgeItems } from "../domain/refresh-refs.ts";
import {
  REDIRECT_FALLBACK_REASON,
  redirectReason,
  routingOfChoice,
  withRouting,
} from "../domain/redirect.ts";
import type { RedirectChoice } from "../domain/redirect.ts";
import { withoutRefusals, withPick } from "../domain/question.ts";
import type { ChatEntryView, ChatPageView, ChatVersions, RelatedView } from "../domain/views.ts";
import {
  answerQuestion,
  getMessages,
  getRelated,
  redirectMessage,
  watchChat,
} from "../remote/chat.remote.ts";
import { chatMutations } from "./chat-mutations.ts";
import { useChatPages, type ChatPages } from "./use-chat-pages.svelte.ts";

export interface ChatHook {
  readonly pages: ChatPages;
  /** The related read; `undefined` while it loads. */
  readonly related: RelatedView | undefined;
  /**
   * Every loaded page and the related read have arrived (or one of them failed). Chips
   * render only then, so those of the messages and of the related panel share one batch.
   */
  readonly ready: boolean;
  /** Why the last redirect of a message, or the last pick of a question, was refused. */
  refusal(messageId: string): string | undefined;
  redirect(messageId: string, choice: RedirectChoice): Promise<void>;
  /** Answers the question `entry` with its choice at `index`. */
  pick(entry: ChatEntryView, index: number): Promise<void>;
}

const sameVersion = (a: ChatVersions, b: ChatVersions, field: keyof ChatVersions): boolean =>
  a[field] === b[field];

/** A refresh that fails is retried by the next live version; nothing to report meanwhile. */
function settle(refresh: Promise<unknown>): void {
  refresh.catch(() => undefined);
}

/** A refused routing mutation and the message it would have routed. */
type Refusal = { readonly messageId: string; readonly reason: string };

type PageOverride = ReturnType<ReturnType<typeof getMessages>["withOverride"]>;

class ChatState implements ChatHook {
  readonly pages: ChatPages;
  readonly #id: () => string;
  readonly #related: ReturnType<typeof getRelated>;
  readonly #follower = createVersionFollower();
  #refusals = $state<Readonly<Record<string, Refusal>>>({});
  /** Reads the stored copies of the loaded forge chips again; the forge is not read. */
  readonly #refreshForge = coalesced(() => {
    const projectId = this.#id();
    return Promise.allSettled(
      shownForgeItems(this.pages.entries).map((item) =>
        resolveForgeItem({ projectId, ...item }).refresh(),
      ),
    );
  });

  constructor(id: () => string, live: boolean) {
    this.#id = id;
    this.pages = useChatPages(id, live);
    this.#related = $derived(getRelated(id()));
    if (live) this.#follow(id);
  }

  /** Follows the live versions; only the main panel does, the related panel reads the same queries. */
  #follow(id: () => string): void {
    const live = $derived(watchChat(id()));
    $effect(() => {
      const versions = live.current;
      if (versions === undefined) return;
      this.#apply(this.#follower.observe(versions, chatMutations.covered(this.#id())));
    });
    $effect(() =>
      chatMutations.onRelease(id(), (carried) => {
        if (carried !== undefined) this.#follower.rebase(carried);
        // What happened besides the mutation (a reply, a routing, a request) is read now.
        this.#apply(this.#follower.flush());
      }),
    );
  }

  get ready(): boolean {
    const pagesSettled = this.pages.ready || this.pages.error !== undefined;
    return (
      pagesSettled && (this.#related.current !== undefined || this.#related.error !== undefined)
    );
  }

  get related(): RelatedView | undefined {
    return this.#related.current;
  }

  refusal = (messageId: string): string | undefined => this.#refusals[messageId]?.reason;

  #apply(change: VersionChange | undefined): void {
    if (change !== undefined) this.#refreshChanged(change.before, change.now);
  }

  /**
   * A new routing refreshes every loaded page and a new message the newest one, a changed forge
   * copy the forge chips, and an item event the related read and the livespec chips.
   */
  #refreshChanged(before: ChatVersions, now: ChatVersions): void {
    const projectId = this.#id();
    const isRouted = !sameVersion(before, now, "routing");
    const isPosted = !sameVersion(before, now, "latest");
    if (isRouted) settle(this.pages.refreshAll());
    if (isPosted && (!isRouted || this.pages.hasNewer)) settle(this.pages.refreshNewest());
    if (!sameVersion(before, now, "forge")) this.#refreshForge();
    if (sameVersion(before, now, "items")) return;
    settle(getRelated(projectId).refresh());
    for (const ref of refreshableRefs(this.pages.entries))
      settle(resolveRef({ projectId, ref }).refresh());
  }

  redirect = (messageId: string, choice: RedirectChoice): Promise<void> => {
    const projectId = this.#id();
    const to = routingOfChoice(choice, new Date().toISOString());
    return this.#mutate(
      messageId,
      messageId,
      (page) => withRouting(page, messageId, to),
      (updates) =>
        redirectMessage({ projectId, messageId, target: choice }).updates(
          ...updates,
          watchChat(projectId),
        ),
    );
  };

  pick = async (entry: ChatEntryView, index: number): Promise<void> => {
    const { question, message } = entry;
    if (question?.choices[index] === undefined) return;
    const projectId = this.#id();
    const at = new Date().toISOString();
    await this.#mutate(
      message.id,
      question.messageId,
      (page) => withPick(page, entry, index, at),
      (updates) =>
        answerQuestion({ projectId, questionId: message.id, choice: index }).updates(
          ...updates,
          watchChat(projectId),
        ),
    );
  };

  /**
   * Runs one routing mutation of the message `messageId`: it clears the refusals about that message,
   * `change` overrides the pages holding it or a question about it until the response refreshes
   * them, and a refusal is kept under `key`.
   */
  async #mutate(
    key: string,
    messageId: string,
    change: (page: ChatPageView) => ChatPageView,
    send: (overrides: readonly PageOverride[]) => Promise<unknown>,
  ): Promise<void> {
    const projectId = this.#id();
    const refused = Object.keys(this.#refusals).filter(
      (at) => this.#refusals[at]?.messageId === messageId,
    );
    this.#refusals = withoutRefusals(this.#refusals, refused);
    const named = this.pages.pagesAbout(messageId);
    const overrides = this.pages.queriesOf(named).map((page) => page.withOverride(change));
    const latestBefore = watchChat(projectId).current?.latest;
    let isPosted = false;
    try {
      await chatMutations.run(
        projectId,
        () => send(overrides),
        () => watchChat(projectId).current,
      );
      isPosted = watchChat(projectId).current?.latest !== latestBefore;
    } catch (cause) {
      this.#refusals = { ...this.#refusals, [key]: { messageId, reason: reasonOf(cause) } };
    } finally {
      await this.pages.settleRouting(messageId, named, isPosted);
    }
  }
}

function reasonOf(cause: unknown): string {
  if (typeof cause === "object" && cause !== null && "body" in cause) {
    const { body } = cause;
    if (
      typeof body === "object" &&
      body !== null &&
      "message" in body &&
      typeof body.message === "string"
    ) {
      return redirectReason(body.message);
    }
  }
  return REDIRECT_FALLBACK_REASON;
}

/** `live` follows the chat's live versions and refreshes what changed; one panel does, not both. */
export function useChat(id: () => string, live: boolean): ChatHook {
  return new ChatState(id, live);
}
