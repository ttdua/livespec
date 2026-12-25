import {
  domainError,
  err,
  ok,
  type Async,
  type ChangeId,
  type SessionId,
  type UnitId,
} from "@livespec/contracts";
import type { LoopReceipt, LoopUnit } from "../../src/domain/facts.ts";
import type { LoopUnits } from "../../src/server/ports.ts";
import { Faults } from "./faults.ts";

export type ScriptedReceipt =
  { receipt: Partial<LoopReceipt> } | { error: string; details?: Record<string, unknown> };

/**
 * In-memory units. Unscripted, a start is red and a finish is green and merged; each receipt is
 * appended and moves the unit's status and rounds.
 */
export class FakeLoopUnits implements LoopUnits {
  readonly faults = new Faults();
  readonly started: UnitId[] = [];
  readonly finished: { unitId: UnitId; sessionId?: SessionId }[] = [];
  /** Unit names whose worktree has uncommitted changes. */
  readonly dirty = new Set<string>();
  /** The units a Stuck request was raised for. */
  readonly stuckRaised = new Set<UnitId>();
  /** Runs while a start is in progress. */
  duringStart: ((unitId: UnitId) => void | Promise<void>) | undefined;
  /** Runs while a finish is in progress. */
  duringFinish: ((unitId: UnitId) => void | Promise<void>) | undefined;
  /** Runs after a finish receipt is recorded. */
  afterFinish: ((unitId: UnitId) => void) | undefined;
  readonly #units = new Map<ChangeId, LoopUnit[]>();
  readonly #starts = new Map<UnitId, ScriptedReceipt[]>();
  readonly #finishes = new Map<UnitId, ScriptedReceipt[]>();

  set(changeId: ChangeId, units: readonly LoopUnit[]): void {
    this.#units.set(changeId, [...units]);
  }

  patch(unitId: UnitId, patch: Partial<LoopUnit>): void {
    for (const units of this.#units.values()) {
      const at = units.findIndex((u) => u.id === unitId);
      const unit = units[at];
      if (unit !== undefined) units[at] = { ...unit, ...patch };
    }
  }

  scriptStart(unitId: UnitId, result: ScriptedReceipt): void {
    this.#starts.set(unitId, [...(this.#starts.get(unitId) ?? []), result]);
  }

  scriptFinish(unitId: UnitId, result: ScriptedReceipt): void {
    this.#finishes.set(unitId, [...(this.#finishes.get(unitId) ?? []), result]);
  }

  ofChange(id: ChangeId): Promise<readonly LoopUnit[]> {
    return this.faults.run("ofChange", () => [...(this.#units.get(id) ?? [])]);
  }

  async start(unitId: UnitId, o: { signal: AbortSignal }): Async<LoopReceipt, string> {
    this.faults.check("start");
    this.started.push(unitId);
    await this.duringStart?.(unitId);
    if (o.signal.aborted) return this.#cancelled();
    if (this.#statusOf(unitId) === "stuck") {
      this.stuckRaised.add(unitId);
      return err(domainError("unit-stuck", "the unit used its budget"));
    }
    if (this.dirty.has(this.#unitOf(unitId)?.name ?? "")) {
      return err(domainError("dirty-worktree", "the unit worktree has uncommitted changes"));
    }
    return this.#record(unitId, "start", this.#starts.get(unitId)?.shift());
  }

  async finish(
    unitId: UnitId,
    o: { sessionId?: SessionId; signal: AbortSignal },
  ): Async<LoopReceipt, string> {
    this.faults.check("finish");
    this.finished.push({ unitId, ...(o.sessionId ? { sessionId: o.sessionId } : {}) });
    await this.duringFinish?.(unitId);
    if (o.signal.aborted) return this.#cancelled();
    const scripted = this.#finishes.get(unitId)?.shift();
    const result = this.#record(unitId, "finish", scripted, o.sessionId);
    if (result.ok && result.value.outcome === "red" && this.#statusOf(unitId) === "stuck") {
      this.stuckRaised.add(unitId);
    }
    this.afterFinish?.(unitId);
    return result;
  }

  worktree(
    _changeId: ChangeId,
    unitName: string,
  ): Async<{ path: string; clean: boolean }, "workspace-failed"> {
    return this.faults.run("worktree", () => {
      if (this.faults.refusal("worktree")) {
        return err(domainError("workspace-failed", "the worktree could not be opened"));
      }
      return ok({ path: `/work/${unitName}`, clean: !this.dirty.has(unitName) });
    });
  }

  #unitOf(unitId: UnitId): LoopUnit | undefined {
    return [...this.#units.values()].flat().find((u) => u.id === unitId);
  }

  #statusOf(unitId: UnitId): LoopUnit["status"] | undefined {
    return this.#unitOf(unitId)?.status;
  }

  #cancelled() {
    return err(domainError("cancelled", "the run was cancelled"));
  }

  #record(
    unitId: UnitId,
    kind: LoopReceipt["kind"],
    scripted: ScriptedReceipt | undefined,
    sessionId?: SessionId,
  ) {
    if (scripted && "error" in scripted) {
      const { error, details } = scripted;
      return err(domainError(error, `scripted refusal ${error}`, details));
    }
    const unit = this.#unitOf(unitId);
    if (unit === undefined) return err(domainError("unit-not-found", "the unit does not exist"));
    const receipt = receiptOf(unit, kind, scripted?.receipt ?? {}, sessionId);
    this.patch(unitId, { receipts: [...unit.receipts, receipt], ...movedBy(unit, receipt) });
    return ok(receipt);
  }
}

function receiptOf(
  unit: LoopUnit,
  kind: LoopReceipt["kind"],
  patch: Partial<LoopReceipt>,
  sessionId: SessionId | undefined,
): LoopReceipt {
  const seq = (unit.receipts.at(-1)?.seq ?? 0) + 1;
  const outcome = patch.outcome ?? (kind === "start" ? "red" : "green");
  return {
    seq,
    kind,
    digest: unit.digest,
    sha: `sha-${seq}`,
    outcome,
    run: { outcome, outputTail: outcome === "red" ? "1 failing" : "ok" },
    ...(kind === "finish" ? { round: unit.roundsUsed + 1 } : {}),
    ...(kind === "finish" && outcome === "green" ? { merge: { sha: `merge-${seq}` } } : {}),
    ...(sessionId ? { sessionId } : {}),
    ...patch,
  };
}

function movedBy(unit: LoopUnit, receipt: LoopReceipt): Partial<LoopUnit> {
  if (receipt.kind === "start") return { status: "running" };
  const roundsUsed = unit.roundsUsed + 1;
  if (receipt.outcome === "green") return { status: "done", roundsUsed };
  return { status: roundsUsed >= unit.budget ? "stuck" : "ready", roundsUsed };
}
