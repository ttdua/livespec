import type { UsageRecordId } from "../../../src/kernel/ids.ts";
import { err, ok } from "../../../src/kernel/result.ts";
import { domainError } from "../../../src/kernel/errors.ts";
import type { Async } from "../../../src/kernel/result.ts";
import type { UsagePort, UsageQuery, UsageRecord } from "../../../src/ports/usage/port.ts";

/** Field-by-field equality; key order never matters and dates compare by instant. */
function sameRecord(a: UsageRecord, b: UsageRecord): boolean {
  return (
    a.id === b.id &&
    a.at.getTime() === b.at.getTime() &&
    a.projectId === b.projectId &&
    a.shapingId === b.shapingId &&
    a.changeId === b.changeId &&
    a.unitId === b.unitId &&
    a.sessionId === b.sessionId &&
    a.role === b.role &&
    a.phaseKind === b.phaseKind &&
    a.agentId === b.agentId &&
    a.modelId === b.modelId &&
    a.tier === b.tier &&
    a.effort === b.effort &&
    a.tokens.input === b.tokens.input &&
    a.tokens.output === b.tokens.output &&
    a.tokens.cacheRead === b.tokens.cacheRead &&
    a.tokens.cacheWrite === b.tokens.cacheWrite &&
    a.durationMs === b.durationMs &&
    a.deciderEntry === b.deciderEntry
  );
}

function copyRecord(r: UsageRecord): UsageRecord {
  return { ...r, at: new Date(r.at.getTime()), tokens: { ...r.tokens } };
}

function matches(r: UsageRecord, q: UsageQuery): boolean {
  if (q.projectId !== undefined && r.projectId !== q.projectId) return false;
  if (q.changeId !== undefined && r.changeId !== q.changeId) return false;
  if (
    q.changeIds !== undefined &&
    (r.changeId === undefined || !q.changeIds.includes(r.changeId))
  ) {
    return false;
  }
  if (q.sessionId !== undefined && r.sessionId !== q.sessionId) return false;
  if (q.from !== undefined && r.at.getTime() < q.from.getTime()) return false;
  if (q.to !== undefined && r.at.getTime() >= q.to.getTime()) return false;
  return true;
}

function byTimeThenId(a: UsageRecord, b: UsageRecord): number {
  const byTime = a.at.getTime() - b.at.getTime();
  if (byTime !== 0) return byTime;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** Deterministic in-memory `UsagePort`; returns and stores copies so callers cannot mutate state. */
export class InMemoryUsage implements UsagePort {
  readonly #records = new Map<UsageRecordId, UsageRecord>();

  record(r: UsageRecord): Async<void, "conflict"> {
    const existing = this.#records.get(r.id);
    if (existing === undefined) {
      this.#records.set(r.id, copyRecord(r));
      return Promise.resolve(ok(undefined));
    }
    if (sameRecord(existing, r)) return Promise.resolve(ok(undefined));
    return Promise.resolve(
      err(domainError("conflict", "usage record id reused with different content")),
    );
  }

  list(q: UsageQuery): Promise<readonly UsageRecord[]> {
    const listed = [...this.#records.values()]
      .filter((r) => matches(r, q))
      .toSorted(byTimeThenId)
      .map(copyRecord);
    return Promise.resolve(listed);
  }

  deleteBefore(cutoff: Date): Promise<number> {
    let deleted = 0;
    for (const [id, r] of this.#records) {
      if (r.at.getTime() < cutoff.getTime()) {
        this.#records.delete(id);
        deleted += 1;
      }
    }
    return Promise.resolve(deleted);
  }
}
