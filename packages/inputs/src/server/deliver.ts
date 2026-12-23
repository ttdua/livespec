import {
  domainError,
  err,
  ok,
  type DomainEvent,
  type DeliverResult,
  type InputId,
  type Result,
  type SessionId,
  type SessionState,
  type Span,
} from "@livespec/contracts";
import { publishAfterCommit, traced } from "@livespec/contracts/app";
import { transact } from "@livespec/store";
import { wakes } from "../domain/rules.ts";
import type { Input } from "../domain/values.ts";
import { reposFor, type InputsUnit } from "./deps.ts";
import type { DeliveryError, DeliveryReport, InputDeliveryDeps } from "./input-delivery.ts";
import type { SessionChains } from "./session-chain.ts";
import { inputStateChanged } from "./input-events.ts";

type DeliverOptions = {
  wake: boolean;
  holdAt?: InputId;
  proceed?: (input: Input) => Promise<boolean>;
};
type Delivered = DeliveryReport["delivered"][number];

/** Delivers the session's queued Inputs in order, serialized on the session chain (design D4). */
export function deliverQueued(
  deps: InputDeliveryDeps,
  chains: SessionChains,
  s: SessionId,
  opts: DeliverOptions,
): Promise<Result<DeliveryReport, DeliveryError>> {
  return traced(deps.tracer, "inputs.deliver", { "session.id": s }, async (span) => {
    const events: DomainEvent[] = [];
    try {
      return await chains.run([s], () => deliverBatch(deps, span, s, opts, events));
    } finally {
      // Outside the session chain, so a handler may deliver on this session again (design D5).
      await publishAfterCommit(deps.bus, events, deps.logger);
    }
  });
}

async function deliverBatch(
  deps: InputDeliveryDeps,
  span: Span,
  s: SessionId,
  opts: DeliverOptions,
  events: DomainEvent[],
): Promise<Result<DeliveryReport, DeliveryError>> {
  const fail = failureFor(deps, s);
  const state = await fail.port(() => deps.port.state(s));
  if (!state.ok) return state;
  const queued = await fail.store(async () =>
    ok(await deps.repos(deps.db).inputs.listBySession(s, ["queued"])),
  );
  if (!queued.ok) return queued;
  const batch = beforeHeld(queued.value, opts.holdAt);
  if (!mayDeliver(state.value, batch, opts.wake)) return ok({ delivered: [] });
  const delivered: Delivered[] = [];
  try {
    for (const input of batch) {
      const go = await failureFor(deps, s, input).store(async () =>
        ok((await opts.proceed?.(input)) ?? true),
      );
      if (!go.ok) return go;
      if (!go.value) break;
      const sent = await fail.port(() =>
        deps.port.deliver(s, { inputId: input.id, text: input.text }),
      );
      if (!sent.ok) return sent;
      const recorded = await recordDelivered(deps, input, s, sent.value, events);
      if (!recorded.ok) return recorded;
      if (!recorded.value) break; // moved away by a transfer; nothing left for this session
      delivered.push({ inputId: input.id, result: sent.value });
    }
    return ok({ delivered });
  } finally {
    span.setAttribute("inputs.count", delivered.length);
  }
}

/** The Inputs enqueued before the held one; all of them when it is not among them. */
function beforeHeld(queued: readonly Input[], holdAt: InputId | undefined): readonly Input[] {
  const at = queued.findIndex((i) => i.id === holdAt);
  return at < 0 ? queued : queued.slice(0, at);
}

/** Closed sessions take nothing; an idle one only when waking is allowed and something wakes it. */
function mayDeliver(state: SessionState, queued: readonly Input[], wake: boolean): boolean {
  if (state === "closed") return false;
  if (state === "idle") return wake && queued.some((i) => wakes(i.class));
  return true;
}

function recordDelivered(
  deps: InputDeliveryDeps,
  input: Input,
  s: SessionId,
  result: DeliverResult,
  published: DomainEvent[],
): Promise<Result<boolean, DeliveryError>> {
  return failureFor(deps, s, input).store(async () => {
    const { value, events } = await transact(deps.db, deps.clock, async (uow: InputsUnit) => {
      const moved = await reposFor(deps.repos, uow).inputs.markDelivered(
        input.id,
        s,
        result,
        deps.clock.now(),
      );
      if (moved) uow.recordEvent(inputStateChanged(deps, input, s, "delivered"));
      return moved;
    });
    published.push(...events);
    return ok(value);
  });
}

/**
 * Turns a thrown store or port call into a result: the store as `store-failed`,
 * a port that throws instead of returning its error as `failed`. Each is logged.
 */
function failureFor(deps: InputDeliveryDeps, s: SessionId, input?: Input) {
  const guard =
    (code: "store-failed" | "failed", what: string) =>
    async <T>(call: () => Promise<Result<T, DeliveryError>>): Promise<Result<T, DeliveryError>> => {
      try {
        return await call();
      } catch (error) {
        const details =
          input === undefined ? { sessionId: s } : { sessionId: s, inputId: input.id };
        deps.logger.warn(`input delivery ${what} failed`, { ...details, error });
        return err(domainError(code, `input delivery ${what} failed for ${s}`, details));
      }
    };
  return { store: guard("store-failed", "store call"), port: guard("failed", "port call") };
}
