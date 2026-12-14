import { ok } from "@livespec/contracts";
import { advance, makeEvent, makeStep, noop, type Decision, type Facts } from "./decision.ts";
import type { Shaping } from "./shaping.ts";

/** Moves a queued Shaping to active; any other stage is left as it is. */
export function decideActivate(shaping: Shaping, f: Facts): Decision {
  if (shaping.state.stage !== "queued") return noop(shaping);
  const next = advance(shaping, f, { state: { stage: "active", activatedAt: f.now } });
  return ok({
    shaping: next,
    steps: [makeStep(next, "activated", f)],
    events: [makeEvent(f, next, "shaping.activated", { shapingId: next.id })],
  });
}
