import type { RequestId } from "@livespec/contracts";
import {
  isGateKind,
  type Request,
  type RequestRound,
  type ThreadMessage,
} from "../../src/domain/request.ts";
import type { RequestRepository } from "../../src/server/ports.ts";

const isOpen = (r: Request) => r.state.stage === "open";
const isWaiting = (r: Request) => r.state.stage === "open" && !r.state.awaitingRevision;
const oldestFirst = (a: Request, b: Request) =>
  a.openedAt.getTime() - b.openedAt.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const changeOf = (r: Request) => (r.subject.kind === "change" ? r.subject.changeId : undefined);

/** One shared in-memory state; the returned factory ignores its executor. */
export function inMemoryRequestRepositories(): () => RequestRepository {
  const requests = new Map<RequestId, Request>();
  const keys = new Map<string, RequestId>();
  const rounds = new Map<RequestId, Map<number, RequestRound>>();
  const messages = new Map<RequestId, ThreadMessage[]>();
  const keyOf = (projectId: string, key: string) => `${projectId}\u0000${key}`;
  const select = (pred: (r: Request) => boolean) =>
    [...requests.values()].filter(pred).toSorted(oldestFirst);

  const repo: RequestRepository = {
    async get(id) {
      return requests.get(id);
    },
    async byKey(projectId, key) {
      const id = keys.get(keyOf(projectId, key));
      return id === undefined ? undefined : requests.get(id);
    },
    async byChangeKey(changeId, key) {
      for (const [scoped, id] of keys) {
        const found = requests.get(id);
        if (
          found !== undefined &&
          changeOf(found) === changeId &&
          scoped === keyOf(found.projectId, key)
        ) {
          return found;
        }
      }
      return undefined;
    },
    async openGate(kind, changeId, phaseId, iteration) {
      return select(
        (r) =>
          r.kind === kind &&
          isOpen(r) &&
          changeOf(r) === changeId &&
          r.origin.phaseId === phaseId &&
          r.origin.iteration === iteration,
      )[0];
    },
    async gates(changeId, phaseId, iteration) {
      return select(
        (r) =>
          isGateKind(r.kind) &&
          changeOf(r) === changeId &&
          r.origin.phaseId === phaseId &&
          r.origin.iteration === iteration,
      );
    },
    async insert(request, firstRound, key) {
      if (requests.has(request.id)) throw new Error(`duplicate request id ${request.id}`);
      if (key !== undefined && keys.has(keyOf(request.projectId, key))) {
        throw new Error(`duplicate idempotency key ${key}`);
      }
      requests.set(request.id, request);
      if (key !== undefined) keys.set(keyOf(request.projectId, key), request.id);
      rounds.set(request.id, new Map([[firstRound.round, firstRound]]));
    },
    async save(request, expectedVersion) {
      const stored = requests.get(request.id);
      if (stored === undefined || stored.version !== expectedVersion) return false;
      requests.set(request.id, request);
      return true;
    },
    async putRound(id, round) {
      const byRound = rounds.get(id) ?? new Map<number, RequestRound>();
      byRound.set(round.round, round);
      rounds.set(id, byRound);
    },
    async rounds(id) {
      return [...(rounds.get(id)?.values() ?? [])].toSorted((a, b) => a.round - b.round);
    },
    async appendMessage(id, message) {
      const thread = messages.get(id) ?? [];
      const stored = { ...message, seq: Math.max(0, ...thread.map((m) => m.seq)) + 1 };
      messages.set(id, [...thread, stored]);
      return stored;
    },
    async thread(id) {
      return messages.get(id) ?? [];
    },
    async listWaiting(projectId) {
      return select((r) => r.projectId === projectId && isWaiting(r));
    },
    async listByItem(projectId, ref) {
      return select((r) => {
        if (r.projectId !== projectId) return false;
        if (ref.kind === "shaping") {
          return r.subject.kind === "shaping" && r.subject.shapingId === ref.shapingId;
        }
        if (r.subject.kind !== "change" || r.subject.changeId !== ref.changeId) return false;
        return ref.kind === "change" || r.subject.unitId === ref.unitId;
      });
    },
    async openByChange(changeId) {
      return select((r) => isOpen(r) && changeOf(r) === changeId);
    },
    async openBlocking(projectId) {
      return select(
        (r) => r.projectId === projectId && isWaiting(r) && r.content.ifNotAnswered.blocking,
      );
    },
  };
  return () => repo;
}
