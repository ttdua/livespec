import { idOf } from "@livespec/contracts";
import type { Reference, ReferenceKind } from "@livespec/references";
import type { RequestContent, RequestRound, RequestView } from "@livespec/requests";

export const at = new Date("2026-03-01T10:00:00.000Z");

export const ref = (kind: ReferenceKind, id: string, version = 1): Reference => ({
  kind,
  id,
  version,
});

export const content = (over: Partial<RequestContent> = {}): RequestContent => ({
  ask: "Which header is trusted?",
  whyNow: "The rate limit needs the client address",
  evidence: [ref("requirement", "req-limit", 2)],
  options: [
    { id: "real-ip", label: "X-Real-IP", consequence: "Nginx sets it", recommended: true },
    {
      id: "forwarded",
      label: "X-Forwarded-For",
      consequence: "Proxies append to it",
      recommended: false,
    },
  ],
  ifNotAnswered: { blocking: true, onLater: "The change waits" },
  briefing: [],
  allowOwnAnswer: true,
  ...over,
});

export const round = (n: number, over: Partial<RequestRound> = {}): RequestRound => ({
  round: n,
  content: content(),
  outcome: "changes-requested",
  notes: `notes of round ${n}`,
  at,
  ...over,
});

/** A stored blocking question of change `per-ip-cap` in `build`, iteration 1. */
export const requestView = (over: Partial<RequestView> = {}): RequestView => ({
  id: idOf("request", "rq-1"),
  projectId: idOf("project", "p-1"),
  kind: "question",
  subject: { kind: "change", changeId: idOf("change", "per-ip-cap") },
  origin: { phaseId: "build", phaseKind: "build", iteration: 1 },
  asker: idOf("session", "s-asker"),
  content: content(),
  state: { stage: "open", awaitingRevision: false },
  round: 1,
  revision: 1,
  version: 1,
  openedAt: at,
  contentVersion: "1|requirement/req-limit@2",
  rounds: [],
  thread: [],
  evidence: [],
  claims: [],
  ...over,
});
