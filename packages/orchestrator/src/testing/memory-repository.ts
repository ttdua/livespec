import type { ProjectId } from "@livespec/contracts";
import type { ChatMessage } from "../domain/message.ts";
import type { ChatStore, Conversation } from "../ports.ts";

type Stored = {
  message: ChatMessage;
  key: string;
  submitted: number;
  handedBack?: number;
  reason?: string;
};

/** In-memory `ChatStore` that passes the same contract as the SQLite one. */
export function inMemoryChatStore(): ChatStore {
  const rows = new Map<ProjectId, Stored[]>();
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

  return {
    async insert(m) {
      const list = of(m.projectId);
      const existing = list.find((s) => s.key === m.key);
      if (existing !== undefined) return { message: existing.message, added: false };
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
    },
    async get(p, id) {
      return find(p, id)?.message;
    },
    async page(p, { beforeSeq, limit }) {
      return of(p)
        .map((s) => s.message)
        .filter((m) => beforeSeq === undefined || m.seq < beforeSeq)
        .toReversed()
        .slice(0, limit);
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
    async pendingSubmissions(p) {
      return all()
        .filter(([project]) => p === undefined || project === p)
        .flatMap(([, list]) => list)
        .filter(
          (s) =>
            s.message.author === "user" &&
            (s.message.thread === undefined || s.handedBack !== undefined) &&
            s.submitted < attemptOf(s),
        )
        .map((s) => ({
          message: s.message,
          attempt: attemptOf(s),
          ...(s.reason === undefined ? {} : { note: s.reason }),
        }));
    },
    async submittedMessages(p) {
      return all()
        .filter(([project]) => project === p)
        .flatMap(([, list]) => list)
        .filter(
          (s) => s.message.author === "user" && s.submitted > 0 && s.submitted >= attemptOf(s),
        )
        .map((s) => ({ id: s.message.id, attempt: attemptOf(s) }));
    },
    async pendingThreadReplies() {
      return all()
        .flatMap(([, list]) => list)
        .map((s) => s.message)
        .filter((m) => m.author === "user" && m.thread !== undefined);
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
