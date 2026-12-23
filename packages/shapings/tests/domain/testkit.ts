import { idOf, type ProjectId, type ShapingId } from "@livespec/contracts";
import type { DomainEvent } from "@livespec/contracts";
import type { Facts } from "../../src/domain/decision.ts";
import type {
  Brief,
  ProposedChange,
  Shaping,
  ShapingPin,
  ShapingSource,
} from "../../src/domain/shaping.ts";

/** Test helpers for the domain tests; not exported from the package. */
export const PIN: ShapingPin = { packId: "agent-skills", versionId: "v2", number: 2 };
export const NOW = new Date(Date.UTC(2026, 11, 20, 10));
export const pid: ProjectId = idOf("project", "p1");
export const sid: ShapingId = idOf("shaping", "s-1");

export function facts(actor: Facts["actor"] = "user"): Facts {
  let n = 0;
  return { now: NOW, actor, eventId: () => idOf("event", `e-${++n}`) };
}

export const types = (events: readonly DomainEvent[]): string[] => events.map((e) => e.type);

export const issueSource = (number: number, version = "v1"): ShapingSource => ({
  kind: "issue",
  number,
  version,
  title: `issue ${number}`,
});

const base = {
  id: sid,
  projectId: pid,
  title: "Rate limits",
  openedAt: NOW,
  updatedAt: NOW,
  pin: PIN,
  round: 1,
  version: 1,
} as const;

export const queued = (): Shaping => ({ ...base, state: { stage: "queued" } });
export const active = (over: Partial<Shaping> = {}): Shaping => ({
  ...base,
  state: { stage: "active", activatedAt: NOW },
  ...over,
});
export const inReview = (brief: Brief = noChangeBrief()): Shaping =>
  active({
    brief,
    state: { stage: "active", activatedAt: NOW, review: { requestId: idOf("request", "r-1") } },
  });
export const approved = (): Shaping => ({
  ...base,
  state: {
    stage: "approved",
    activatedAt: NOW,
    closedAt: NOW,
    outcome: { created: [], amended: [] },
  },
});
export const declined = (): Shaping => ({
  ...base,
  state: { stage: "declined", closedAt: NOW, reason: "no" },
});

export const noChangeBrief = (): Brief => ({
  decisions: [],
  changes: [],
  amendments: [],
  noChangeReason: "done",
});

export const proposed = (name: string, over: Partial<ProposedChange> = {}): ProposedChange => ({
  base: name,
  intent: `intent of ${name}`,
  scope: "scope",
  outOfScope: "none",
  affected: [],
  constraints: [],
  openQuestions: [],
  priority: "normal",
  dependsOn: [],
  tags: [],
  covers: [],
  ...over,
});
