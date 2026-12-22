import { idOf, type RequestId, type SessionId } from "@livespec/contracts";
import type { Facts } from "../../src/domain/decision.ts";
import type { Request, RequestContent } from "../../src/domain/request.ts";
import type { NewRequestValid } from "../../src/domain/validate-request.ts";

/** Test helpers for the decision tests; not exported from the package. */
export const NOW = new Date(Date.UTC(2026, 11, 21, 10));
export const rid: RequestId = idOf("request", "r1");
export const sid = (raw: string): SessionId => idOf("session", raw);

export function facts(): Facts {
  let n = 0;
  return { now: NOW, eventId: () => idOf("event", `e-${++n}`) };
}

export const content: RequestContent = {
  ask: "Which address?",
  whyNow: "Blocks the build",
  evidence: [{ kind: "document", id: "d1", version: 1 }],
  options: [
    { id: "a", label: "Socket", consequence: "uses socket", recommended: true },
    { id: "b", label: "Port", consequence: "uses port", recommended: false },
  ],
  ifNotAnswered: { blocking: true, onLater: "waits" },
  briefing: [],
  allowOwnAnswer: false,
};

export const valid = (over: Partial<NewRequestValid> = {}): NewRequestValid => ({
  projectId: idOf("project", "p1"),
  kind: "question",
  subject: { kind: "change", changeId: idOf("change", "c1") },
  origin: { phaseId: "define", phaseKind: "specify", iteration: 1 },
  asker: sid("s1"),
  content,
  ...over,
});

export function openRequest(over: Partial<Request> = {}): Request {
  const v = valid();
  return {
    id: rid,
    projectId: v.projectId,
    kind: v.kind,
    subject: v.subject,
    origin: v.origin,
    ...(v.asker === undefined ? {} : { asker: v.asker }),
    content,
    state: { stage: "open", awaitingRevision: false },
    round: 1,
    revision: 1,
    version: 1,
    openedAt: NOW,
    ...over,
  };
}

export function noAsker(): Request {
  const { asker: _asker, ...rest } = openRequest();
  return rest;
}
