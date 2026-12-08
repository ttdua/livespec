import {
  domainError,
  err,
  ok,
  sameModel,
  type AgentId,
  type Async,
  type ModelRef,
  type SessionId,
  type SessionRole,
} from "@livespec/contracts";

export type SlotPurpose = "work" | "user-wake";
export type SlotLimitKind = "agent" | "model" | "shaping" | "total";

export type SessionLimits = () => Promise<{ totalSessions: number; shapingSessions: number }>;

export type SlotRequest = Readonly<{
  sessionId: SessionId;
  model: ModelRef;
  role: SessionRole;
  purpose: SlotPurpose;
}>;

export interface SlotLedger {
  /** A held session id returns its existing slot before any limit or role check. */
  acquire(r: SlotRequest): Async<SlotRequest, "no-free-slot" | "invalid-role">;
  release(id: SessionId): void;
  /** Reports whether an acquire would succeed now, without holding a slot. */
  wouldFit(r: Omit<SlotRequest, "sessionId">): Promise<boolean>;
  held(): readonly SlotRequest[];
}

export type SlotLedgerDeps = {
  limits: SessionLimits;
  agentLimit(id: AgentId): Promise<number | undefined>;
  modelLimit(ref: ModelRef): Promise<number | undefined>;
};

export function createSlotLedger(deps: SlotLedgerDeps): SlotLedger {
  const slots = new Map<SessionId, SlotRequest>();
  let chain: Promise<unknown> = Promise.resolve();

  async function firstFullLimit(
    r: Omit<SlotRequest, "sessionId">,
  ): Promise<SlotLimitKind | undefined> {
    const all = [...slots.values()];
    const agentLimit = await deps.agentLimit(r.model.agentId);
    if (
      agentLimit === undefined ||
      all.filter((s) => s.model.agentId === r.model.agentId).length >= agentLimit
    ) {
      return "agent";
    }
    const modelLimit = await deps.modelLimit(r.model);
    if (
      modelLimit !== undefined &&
      all.filter((s) => sameModel(s.model, r.model)).length >= modelLimit
    ) {
      return "model";
    }
    const limits = await deps.limits();
    if (
      r.role === "shaping" &&
      all.filter((s) => s.role === "shaping").length >= limits.shapingSessions
    ) {
      return "shaping";
    }
    const total = limits.totalSessions + (r.purpose === "user-wake" ? 1 : 0);
    return all.length >= total ? "total" : undefined;
  }

  async function doAcquire(r: SlotRequest) {
    const existing = slots.get(r.sessionId);
    if (existing !== undefined) return ok(existing);
    if (r.role === "orchestrator") {
      return err(domainError("invalid-role" as const, "orchestrator sessions take no worker slot"));
    }
    const full = await firstFullLimit(r);
    if (full !== undefined) {
      return err(
        domainError("no-free-slot" as const, `no free slot: ${full} limit reached`, {
          limit: full,
        }),
      );
    }
    slots.set(r.sessionId, r);
    return ok(r);
  }

  return {
    acquire(r) {
      const run = chain.then(() => doAcquire(r));
      chain = run.catch(() => undefined);
      return run;
    },
    release(id) {
      slots.delete(id);
    },
    async wouldFit(r) {
      if (r.role === "orchestrator") return false;
      return (await firstFullLimit(r)) === undefined;
    },
    held() {
      return [...slots.values()];
    },
  };
}
