import { domainError, err, ok, type ChangeId, type ProjectMode } from "@livespec/contracts";
import type { DeciderEntry, DeciderStrategy } from "../domain/entry.ts";
import { EFFORT_SEED, validateParameters, type EffortParameters } from "../domain/effort-params.ts";
import { TIER_SEED, validateTierParameters, type TierParameters } from "../domain/tier-params.ts";
import type { DecisionRecord } from "../domain/records.ts";
import type { DeciderStore } from "../server/ports.ts";

const copy = <T>(value: T): T => structuredClone(value);

/** In-memory `DeciderStore`; every read and write is a structured clone. */
export function memoryDeciderStore(): DeciderStore {
  const entries = new Map<string, DeciderEntry>();
  const parameters = new Map<ProjectMode, EffortParameters>();
  const tierParameters = new Map<ProjectMode, TierParameters>();
  const decisions: DecisionRecord[] = [];
  let strategy: DeciderStrategy = "ordered";

  const milestoneKey = (r: Pick<DecisionRecord, "sessionId" | "milestoneId">) =>
    r.sessionId === undefined || r.milestoneId === undefined
      ? undefined
      : JSON.stringify([r.sessionId, r.milestoneId]);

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
    },
    async insertDecision(r) {
      const key = milestoneKey(r);
      const taken =
        decisions.some((d) => d.id === r.id) ||
        (key !== undefined && decisions.some((d) => milestoneKey(d) === key));
      if (taken) return err(domainError("decision-exists", `decision ${r.id} already recorded`));
      decisions.push(copy(r));
      return ok(undefined);
    },
    async findDecisionByMilestone(sessionId, milestoneId) {
      const found = decisions.find(
        (d) => d.sessionId === sessionId && d.milestoneId === milestoneId,
      );
      return found === undefined ? undefined : copy(found);
    },
    async listDecisions(changeId: ChangeId) {
      const rows = decisions.filter((d) => d.changeId === changeId);
      // Array.prototype.toSorted is stable, so ties keep insertion order.
      return copy(rows.toSorted((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime()));
    },
    async listTuningDecisions(mode, limit) {
      if (limit <= 0) return [];
      const byTime = (a: DecisionRecord, b: DecisionRecord) =>
        a.occurredAt.getTime() - b.occurredAt.getTime();
      const latest = decisions
        .filter((d) => d.kind === "session" && d.mode === mode)
        .toSorted(byTime)
        .slice(-limit);
      const sessions = new Set(latest.map((d) => d.sessionId));
      const kept = new Set(latest);
      const wanted = decisions.filter(
        (d) =>
          kept.has(d) ||
          (d.kind === "effort" && d.sessionId !== undefined && sessions.has(d.sessionId)),
      );
      // Array.prototype.toSorted is stable, so ties keep insertion order.
      return copy(wanted.toSorted(byTime));
    },
  };
}
