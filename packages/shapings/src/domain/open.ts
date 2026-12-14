import { ok, type DomainEvent, type ShapingId } from "@livespec/contracts";
import { makeEvent, makeStep, type Decision, type Facts, type NewStep } from "./decision.ts";
import type { OpenShaping, Shaping, ShapingPin } from "./shaping.ts";

export type OpenContext = Readonly<{
  id: ShapingId;
  pin: ShapingPin;
  activeCount: number;
  limit: number;
  /** Some Shaping is queued: a new one never overtakes it. */
  queued: boolean;
}>;

export function decideOpen(input: OpenShaping, ctx: OpenContext, f: Facts): Decision {
  const active = ctx.activeCount < ctx.limit && !ctx.queued;
  const base = {
    id: ctx.id,
    projectId: input.projectId,
    title: input.title,
    openedAt: f.now,
    updatedAt: f.now,
    pin: ctx.pin,
    round: 1,
    version: 1,
  };
  const shaping: Shaping = active
    ? { ...base, state: { stage: "active", activatedAt: f.now } }
    : { ...base, state: { stage: "queued" } };
  const steps: NewStep[] = [makeStep(shaping, "opened", f)];
  const events: DomainEvent[] = [
    makeEvent(f, shaping, "shaping.opened", { shapingId: shaping.id }),
  ];
  if (active) {
    steps.push(makeStep(shaping, "activated", f));
    events.push(makeEvent(f, shaping, "shaping.activated", { shapingId: shaping.id }));
  }
  return ok({ shaping, steps, events });
}
