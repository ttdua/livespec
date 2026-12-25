import { domainError, err, ok, type ChangeId, type ProjectMode } from "@livespec/contracts";
import type { DeciderEntry, DeciderStrategy } from "../../src/domain/entry.ts";
import {
  EFFORT_SEED,
  validateParameters,
  type EffortParameters,
} from "../../src/domain/effort-params.ts";
import {
  TIER_SEED,
  validateTierParameters,
  type TierParameters,
} from "../../src/domain/tier-params.ts";
import type { DecisionRecord } from "../../src/domain/records.ts";
import { POLICY_SEED, validatePolicy } from "../../src/domain/tuning/policy.ts";
import { TARGET_SEED, validateTargets } from "../../src/domain/tuning/targets.ts";
import type {
  TargetMix,
  TuningHistoryEntry,
  TuningPolicy,
  TuningState,
} from "../../src/domain/tuning/types.ts";
import type { DeciderStore } from "../../src/server/ports.ts";

const copy = <T>(value: T): T => structuredClone(value);

/** In-memory `DeciderStore`; every read and write is a structured clone. */
export function memoryDeciderStore(): DeciderStore {
  const entries = new Map<string, DeciderEntry>();
  const parameters = new Map<ProjectMode, EffortParameters>();
  const tierParameters = new Map<ProjectMode, TierParameters>();
  const decisions: DecisionRecord[] = [];
  const targets = new Map<string, TargetMix>();
  const states = new Map<string, TuningState>();
  const history: TuningHistoryEntry[] = [];
  let policy: TuningPolicy | undefined;
  let strategy: DeciderStrategy = "ordered";
  const targetKey = (t: Pick<TargetMix, "mode" | "kind">) => JSON.stringify([t.mode, t.kind]);
  const stateKey = (t: Pick<TuningState, "parameter" | "mode">) =>
    JSON.stringify([t.parameter, t.mode]);

  /** The `(session, trigger)` keys a record holds; none without a session. */
  const triggerKeys = (r: Pick<DecisionRecord, "sessionId" | "triggers">): string[] =>
    r.sessionId === undefined
      ? []
      : (r.triggers ?? []).map((t) => JSON.stringify([r.sessionId, t.id]));

  return {
    async listEntries() {
      return copy([...entries.values()].toSorted((a, b) => a.position - b.position));
    },
    async insertEntry(e) {
      if (entries.has(e.id)) {
        return err(domainError("entry-exists", `decider ${e.id} already exists`));
      }
      entries.set(e.id, copy(e));
      return ok(undefined);
    },
    async saveEntry(e) {
      entries.set(e.id, copy(e));
    },
    async removeEntry(id) {
      return entries.delete(id);
    },
    async reorder(ids) {
      ids.forEach((id, position) => {
        const entry = entries.get(id);
        if (entry !== undefined) entries.set(id, { ...entry, position });
      });
    },
    async getStrategy() {
      return strategy;
    },
    async setStrategy(s) {
      strategy = s;
    },
    async getParameters(mode) {
      const p = parameters.get(mode);
      return p === undefined ? undefined : copy(p);
    },
    async saveParameters(p) {
      const valid = validateParameters(p);
      if (!valid.ok) return valid;
      parameters.set(p.mode, copy(p));
      return ok(undefined);
    },
    async getTierParameters(mode) {
      const p = tierParameters.get(mode);
      return p === undefined ? undefined : copy(p);
    },
    async saveTierParameters(p) {
      const valid = validateTierParameters(p);
      if (!valid.ok) return valid;
      tierParameters.set(p.mode, copy(p));
      return ok(undefined);
    },
    async seed() {
      for (const p of EFFORT_SEED) if (!parameters.has(p.mode)) parameters.set(p.mode, copy(p));
      for (const p of TIER_SEED) {
        if (!tierParameters.has(p.mode)) tierParameters.set(p.mode, copy(p));
      }
      for (const t of TARGET_SEED) {
        if (!targets.has(targetKey(t)))
          targets.set(targetKey(t), copy({ ...t, setAt: new Date(0) }));
      }
      policy ??= copy(POLICY_SEED);
    },
    async insertDecision(r) {
      const own = triggerKeys(r);
      const keys = new Set(own);
      const taken =
        keys.size < own.length ||
        decisions.some((d) => d.id === r.id) ||
        decisions.some((d) => triggerKeys(d).some((k) => keys.has(k)));
      if (taken) return err(domainError("decision-exists", `decision ${r.id} already recorded`));
      decisions.push(copy(r));
      return ok(undefined);
    },
    async findDecisionsByTriggers(sessionId, ids) {
      const wanted = new Set(ids);
      const hits = decisions.filter(
        (d) => d.sessionId === sessionId && d.triggers?.some((t) => wanted.has(t.id)),
      );
      const decided = new Set(
        hits.flatMap((d) => (d.triggers ?? []).map((t) => t.id).filter((id) => wanted.has(id))),
      );
      // Stable sort: ties on time keep insertion order, the last one is the latest.
      const latest = hits
        .toSorted((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime())
        .at(-1);
      return latest === undefined ? { decided } : { latest: copy(latest), decided };
    },
    async listDecisions(changeId: ChangeId) {
      const rows = decisions.filter((d) => d.changeId === changeId);
      // Array.prototype.toSorted is stable, so ties keep insertion order.
      return copy(rows.toSorted((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime()));
    },
    async sessionRecords(sessionId, limit) {
      const byTime = (a: DecisionRecord, b: DecisionRecord) =>
        a.occurredAt.getTime() - b.occurredAt.getTime();
      const own = decisions.filter((d) => d.sessionId === sessionId);
      const session = own
        .filter((d) => d.kind === "session")
        .toSorted(byTime)
        .at(-1);
      const efforts = own.filter((d) => d.kind === "effort").toSorted(byTime);
      return copy({
        ...(session === undefined ? {} : { session }),
        efforts: efforts.slice(-limit),
        truncated: efforts.length > limit,
      });
    },
    async listTuningDecisions(mode, limit) {
      if (limit <= 0) return [];
      const byTime = (a: DecisionRecord, b: DecisionRecord) =>
        a.occurredAt.getTime() - b.occurredAt.getTime();
      const ofMode = decisions
        .filter((d) => d.kind === "session" && d.mode === mode)
        .toSorted(byTime);
      const latestOf = new Map(
        ofMode.filter((d) => d.answer !== null).map((d) => [d.sessionId ?? d.id, d]),
      );
      const launches = ofMode.filter((d) => latestOf.get(d.sessionId ?? d.id) === d);
      const oldest = launches.slice(-limit)[0];
      const full = launches.length >= limit && oldest !== undefined;
      const window = full ? ofMode.slice(ofMode.indexOf(oldest)) : ofMode;
      const sessions = new Set(window.map((d) => d.sessionId));
      const kept = new Set(window);
      const wanted = decisions.filter(
        (d) =>
          kept.has(d) ||
          (d.kind === "effort" && d.sessionId !== undefined && sessions.has(d.sessionId)),
      );
      // Array.prototype.toSorted is stable, so ties keep insertion order.
      return copy(wanted.toSorted(byTime));
    },
    async getTargets() {
      return copy(
        [...targets.values()].toSorted((a, b) =>
          targetKey(a) < targetKey(b) ? -1 : targetKey(a) > targetKey(b) ? 1 : 0,
        ),
      );
    },
    async saveTargets(t) {
      const valid = validateTargets(t);
      if (!valid.ok) return valid;
      targets.set(targetKey(t), copy(t));
      return ok(undefined);
    },
    async getPolicy() {
      return copy(policy ?? POLICY_SEED);
    },
    async savePolicy(p) {
      const valid = validatePolicy(p);
      if (!valid.ok) return valid;
      policy = copy(p);
      return ok(undefined);
    },
    async getTuningStates() {
      return copy([...states.values()]);
    },
    async listHistory(q) {
      const wanted = history.filter(
        (e) =>
          (q.mode === undefined || e.mode === q.mode) &&
          (q.parameter === undefined || e.parameter === q.parameter),
      );
      // Newest first; ties newest-inserted first (reverse before the stable sort).
      const newest = wanted.toReversed().toSorted((a, b) => b.at.getTime() - a.at.getTime());
      return copy(newest.slice(0, Math.max(0, q.limit)));
    },
    async findHistory(id) {
      const found = history.find((e) => e.id === id);
      return found === undefined ? undefined : copy(found);
    },
    async commitTuning(w) {
      if (w.effort !== undefined) {
        const valid = validateParameters(w.effort);
        if (!valid.ok) return valid;
      }
      if (w.tier !== undefined) {
        const valid = validateTierParameters(w.tier);
        if (!valid.ok) return valid;
      }
      if (w.effort !== undefined) parameters.set(w.effort.mode, copy(w.effort));
      if (w.tier !== undefined) tierParameters.set(w.tier.mode, copy(w.tier));
      history.push(...copy(w.entries));
      for (const state of w.states) states.set(stateKey(state), copy(state));
      return ok(undefined);
    },
  };
}
