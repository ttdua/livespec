import { type ModelScoring } from "@livespec/contracts";
import type { SeededTrait } from "./cache-trait.ts";
import type { WorkerModel } from "./values.ts";

/** Applies a decider scoring; fields the user set (`source: user`) are kept. */
export function applyScoring(m: WorkerModel, s: ModelScoring): WorkerModel {
  let next: WorkerModel = m;
  if (m.tierSource !== "user") {
    next = { ...next, tier: s.tier, tierSource: "decider" };
  }
  if (m.scoresSource !== "user") {
    next = { ...next, scores: { ...s.scores }, scoresSource: "decider" };
  }
  if (s.effortChangeBreaksCache !== undefined && m.breaksCacheSource !== "user") {
    next = {
      ...next,
      breaksCache: s.effortChangeBreaksCache,
      breaksCacheSource: "decider",
    };
  }
  return next;
}

/** A cache loss after an effort change overrides any source. */
export function applyMeasuredLoss(m: WorkerModel): WorkerModel {
  return { ...m, breaksCache: true, breaksCacheSource: "measured" };
}

/** A seed never replaces a trait whose source is not `seed`. */
export function applySeed(m: WorkerModel, seed: SeededTrait): WorkerModel {
  if (seed.breaksCache === undefined) return m;
  if (m.breaksCacheSource !== undefined && m.breaksCacheSource !== "seed") return m;
  return { ...m, breaksCache: seed.breaksCache, breaksCacheSource: "seed" };
}
