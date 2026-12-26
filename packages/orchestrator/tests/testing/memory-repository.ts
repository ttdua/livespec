import type { ProjectId } from "@livespec/contracts";
import type { ChatQuestion } from "../../src/domain/clarification.ts";
import type { ChatMessage, NewChatMessage } from "../../src/domain/message.ts";
import type { ChatStore, Conversation, PageOf, PageRequest } from "../../src/ports.ts";

type Stored = {
  message: ChatMessage;
  key: string;
  submitted: number;
  handedBack?: number;
  reason?: string;
  routed?: number;
  clarified?: number;
};

type StoredQuestion = {
  projectId: ProjectId;
  /** Id of the message that asks. */
  id: string;
  asks: Pick<ChatQuestion, "messageId" | "attempt" | "choices">;
  claim?: Pick<NonNullable<ChatQuestion["settled"]>, "target" | "by">;
  done: boolean;
};

/** In-memory `ChatStore` that passes the same contract as the SQLite one. */
export function inMemoryChatStore(): ChatStore {
  const rows = new Map<ProjectId, Stored[]>();
  const questions: StoredQuestion[] = [];
  const conversations = new Map<ProjectId, { conversationId: string; wakes: number }>();
  const ownRequests = new Set<string>();
  const undelivered: { projectId: ProjectId; eventId: string; route: string; attempts: number }[] =
    [];
  /** `<projectId>/<key>` → change id of a scope decision being opened. */
  const pendingScope = new Map<string, string>();

  const of = (p: ProjectId): Stored[] => rows.get(p) ?? [];
  const find = (p: ProjectId, id: string) => of(p).find((s) => s.message.id === id);
  const attemptOf = (s: Stored): number => s.handedBack ?? 1;
  const all = () => [...rows.entries()].toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

  const questionOf = (q: StoredQuestion): ChatQuestion => ({
    ...q.asks,
    ...(find(q.projectId, q.asks.messageId)?.handedBack === q.asks.attempt
      ? { withdrawn: true }
      : {}),
    ...(q.claim === undefined ? {} : { settled: { ...q.claim, done: q.done } }),
  });
  /** The message as the store returns it: with its question and clarified attempt. */
  const view = (s: Stored): ChatMessage => {
    const { projectId, id } = s.message;
    const asking = questions.find((q) => q.projectId === projectId && q.id === id);
    return {
      ...s.message,
      ...(asking === undefined ? {} : { question: questionOf(asking) }),
      ...(s.clarified === undefined || s.clarified === s.handedBack
        ? {}
        : { clarifiedAttempt: s.clarified }),
    };
  };
  const viewOf = (p: ProjectId, id: string) => {
    const s = find(p, id);
    return s === undefined ? undefined : view(s);
  };
  const findQuestion = (p: ProjectId, messageId: string, attempt: number) =>
    questions.find(
      (q) => q.projectId === p && q.asks.messageId === messageId && q.asks.attempt === attempt,
    );

  const insert = (m: NewChatMessage): { message: ChatMessage; added: boolean } => {
    const list = of(m.projectId);
    const existing = list.find((s) => s.key === m.key);
    if (existing !== undefined) return { message: view(existing), added: false };
    const message: ChatMessage = {
      id: `msg-${list.length + 1}`,
      projectId: m.projectId,
      seq: list.length + 1,
      author: m.author,
      text: m.text,
      at: m.at,
      references: m.references,
      widgets: m.widgets,
      ...(m.thread === undefined ? {} : { thread: m.thread }),
      ...(m.replyTo === undefined ? {} : { replyTo: m.replyTo }),
    };
    rows.set(m.projectId, [...list, { message, key: m.key, submitted: 0 }]);
    return { message, added: true };
  };

  const pendingOf = (s: Stored) => ({
    message: view(s),
    attempt: attemptOf(s),
    ...(s.reason === undefined ? {} : { note: s.reason }),
  });
  const isPending = (s: Stored) =>
    s.message.author === "user" &&
    (s.message.thread === undefined || s.handedBack !== undefined) &&
    s.submitted < attemptOf(s);

  /** Cuts rows already in `(project, seq)` order after the cursor to one page. */
  const pageOf = <T extends { message: ChatMessage }>(
    items: readonly T[],
    { after, limit }: PageRequest,
  ): PageOf<T> => {
    const rest = items.filter(
      (i) =>
        after === undefined ||
        i.message.projectId > after.projectId ||
        (i.message.projectId === after.projectId && i.message.seq > after.seq),
    );
    const cut = rest.slice(0, limit);
    const last = cut.at(-1);
    return {
      items: cut,
      ...(cut.length < limit || last === undefined
        ? {}
        : { next: { projectId: last.message.projectId, seq: last.message.seq } }),
    };
  };

  return {
    insert: async (m) => insert(m),
    async insertQuestion(m, asks) {
      const { message, added } = insert(m);
      if (!added) return { message, added };
      questions.push({ projectId: m.projectId, id: message.id, asks, done: false });
      const asked = find(m.projectId, asks.messageId);
      if (asked !== undefined) asked.clarified = asks.attempt;
      return { message: viewOf(m.projectId, message.id) ?? message, added };
    },
    async questionAbout(p, messageId, attempt) {
      const q = findQuestion(p, messageId, attempt);
      return q === undefined ? undefined : viewOf(p, q.id);
    },
    async unsettledQuestions(p) {
      const superseded = (q: StoredQuestion) =>
        q.asks.attempt < (find(q.projectId, q.asks.messageId)?.routed ?? 0);
      const open = new Set(
        questions.filter((q) => !q.done && !superseded(q)).map((q) => `${q.projectId}/${q.id}`),
      );
      return all()
        .filter(([project]) => project === p)
        .flatMap(([, list]) => list.toReversed())
        .filter((s) => open.has(`${s.message.projectId}/${s.message.id}`))
        .map(view);
    },
    async claimedQuestions() {
      return questions
        .filter((q) => !q.done && q.claim !== undefined)
        .map((q) => ({ projectId: q.projectId, messageId: q.asks.messageId, questionId: q.id }));
    },
    async claimQuestion(p, messageId, attempt, target, by) {
      const q = findQuestion(p, messageId, attempt);
      if (q === undefined || q.done || q.claim !== undefined) return false;
      q.claim = { target, by };
      return true;
    },
    async releaseQuestion(p, messageId, attempt) {
      const q = findQuestion(p, messageId, attempt);
      if (q !== undefined && !q.done) delete q.claim;
    },
    async finishQuestions(p, items) {
      for (const { messageId, attempt } of items) {
        const q = findQuestion(p, messageId, attempt);
        if (q !== undefined) q.done = true;
      }
    },
    get: async (p, id) => viewOf(p, id),
    async many(p, ids) {
      return of(p)
        .filter((s) => ids.includes(s.message.id))
        .map(view);
    },
    async page(p, { beforeSeq, fromSeq, limit, thread }) {
      const inRange = of(p)
        .map(view)
        .filter((m) => beforeSeq === undefined || m.seq < beforeSeq)
        .filter((m) => fromSeq === undefined || m.seq >= fromSeq)
        .filter(
          (m) =>
            thread === undefined || (m.thread?.kind === thread.kind && m.thread.id === thread.id),
        );
      return fromSeq === undefined
        ? inRange.toReversed().slice(0, limit)
        : inRange.slice(0, limit).toReversed();
    },
    async markSubmitted(p, id, attempt) {
      const s = find(p, id);
      if (s !== undefined) s.submitted = Math.max(s.submitted, attempt);
    },
    async markHandedBack(p, id, attempt, _at, reason) {
      const s = find(p, id);
      if (s === undefined || (s.handedBack !== undefined && s.handedBack >= attempt)) return false;
      s.handedBack = attempt;
      s.reason = reason;
      return true;
    },
    async isHandedBack(p, id, currentAttempt) {
      return find(p, id)?.handedBack === currentAttempt;
    },
    async handedBackReason(p, id, attempt) {
      const s = find(p, id);
      return s?.handedBack === attempt ? (s.reason ?? "") : undefined;
    },
    async pendingSubmissions(p) {
      return all()
        .filter(([project]) => project === p)
        .flatMap(([, list]) => list)
        .filter(isPending)
        .map(pendingOf);
    },
    async pendingSubmissionsPage(page) {
      const pending = all()
        .flatMap(([, list]) => list)
        .filter(isPending)
        .map(pendingOf);
      return pageOf(pending, page);
    },
    async markRouted(p, items) {
      for (const { id, attempt } of items) {
        const s = find(p, id);
        if (s !== undefined) s.routed = Math.max(s.routed ?? 0, attempt);
      }
    },
    async handedBackAmong(p, items) {
      return new Set(items.filter((i) => find(p, i.id)?.handedBack === i.attempt).map((i) => i.id));
    },
    async routingCandidates(p, page) {
      const candidates = of(p)
        .filter(
          (s) =>
            s.message.author === "user" &&
            s.submitted > 0 &&
            s.submitted >= attemptOf(s) &&
            (s.routed === undefined || (s.handedBack !== undefined && s.routed <= s.handedBack)),
        )
        .map((s) => ({ message: s.message, id: s.message.id, attempt: attemptOf(s) }));
      const { items, next } = pageOf(candidates, page);
      return {
        items: items.map(({ id, attempt }) => ({ id, attempt })),
        ...(next === undefined ? {} : { next }),
      };
    },
    async pendingThreadRepliesPage(page) {
      const replies = all()
        .flatMap(([, list]) => list)
        .filter(
          (s) =>
            s.message.author === "user" &&
            s.message.thread !== undefined &&
            s.routed === undefined &&
            s.submitted === 0 &&
            s.handedBack === undefined,
        );
      const { items, next } = pageOf(replies, page);
      return { items: items.map(view), ...(next === undefined ? {} : { next }) };
    },
    async rememberUndelivered(p, eventId, route) {
      if (!undelivered.some((u) => u.projectId === p && u.eventId === eventId)) {
        undelivered.push({ projectId: p, eventId, route, attempts: 0 });
      }
    },
    async undelivered(p) {
      return undelivered
        .filter((u) => p === undefined || u.projectId === p)
        .map(({ projectId, eventId, route }) => ({ projectId, eventId, route }));
    },
    async recordRedeliveryFailure(p, eventId) {
      const row = undelivered.find((u) => u.projectId === p && u.eventId === eventId);
      if (row === undefined) return 0;
      row.attempts += 1;
      return row.attempts;
    },
    async forgetUndelivered(p, eventId) {
      const at = undelivered.findIndex((u) => u.projectId === p && u.eventId === eventId);
      if (at >= 0) undelivered.splice(at, 1);
    },
    async conversationOf(p): Promise<Conversation | undefined> {
      const c = conversations.get(p);
      return c === undefined ? undefined : { ...c };
    },
    async saveConversation(p, conversationId) {
      const existing = conversations.get(p);
      if (existing !== undefined) return existing.conversationId;
      conversations.set(p, { conversationId, wakes: 0 });
      return conversationId;
    },
    async recordWake(p) {
      const c = conversations.get(p);
      if (c === undefined) return 0;
      c.wakes += 1;
      return c.wakes;
    },
    async rememberOwnRequest(requestId) {
      ownRequests.add(requestId);
    },
    async isOwnRequest(requestId) {
      return ownRequests.has(requestId);
    },
    async markScopeDecisionPending(p, changeId, key) {
      pendingScope.set(`${p}/${key}`, changeId);
    },
    async resolveScopeDecision(p, key, requestId) {
      if (requestId !== undefined) ownRequests.add(requestId);
      pendingScope.delete(`${p}/${key}`);
    },
    async clearPendingScopeDecisions() {
      pendingScope.clear();
    },
    async hasPendingScopeDecision(p, changeId) {
      return [...pendingScope].some(([k, c]) => k.startsWith(`${p}/`) && c === changeId);
    },
  };
}
