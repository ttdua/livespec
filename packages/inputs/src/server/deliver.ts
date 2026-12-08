import {
  domainError,
  err,
  ok,
  type DeliverResult,
  type Result,
  type SessionId,
  type SessionState,
  type Span,
} from "@livespec/contracts";
import { transact } from "@livespec/store";
import { wakes } from "../domain/rules.ts";
import type { Input } from "../domain/values.ts";
import { reposFor, type InputsUnit } from "./deps.ts";
import type { DeliveryError, DeliveryReport, InputDeliveryDeps } from "./input-delivery.ts";
import type { SessionChains } from "./session-chain.ts";
import { traced } from "./traced.ts";

type Delivered = DeliveryReport["delivered"][number];

/** Delivers the session's queued Inputs in order, serialized on the session chain (design D4). */
export function deliverQueued(
  deps: InputDeliveryDeps,
  chains: SessionChains,
  s: SessionId,
  opts: { wake: boolean },
): Promise<Result<DeliveryReport, DeliveryError>> {
  return traced(deps.tracer, "inputs.deliver", { "session.id": s }, (span) =>
    chains.run([s], () => deliverBatch(deps, span, s, opts)),
  );
}

async function deliverBatch(
  deps: InputDeliveryDeps,
  span: Span,
  s: SessionId,
  opts: { wake: boolean },
): Promise<Result<DeliveryReport, DeliveryError>> {
  const state = await deps.port.state(s);
  if (!state.ok) return state;
  const queued = await deps.repos(deps.db).inputs.listBySession(s, ["queued"]);
  if (!mayDeliver(state.value, queued, opts.wake)) return ok({ delivered: [] });
  const delivered: Delivered[] = [];
  try {
    for (const input of queued) {
      const sent = await deps.port.deliver(s, { inputId: input.id, text: input.text });
      if (!sent.ok) return sent;
      const recorded = await recordDelivered(deps, input, s, sent.value);
      if (!recorded.ok) return recorded;
      if (!recorded.value) break; // moved away by a transfer; nothing left for this session
      delivered.push({ inputId: input.id, result: sent.value });
    }
    return ok({ delivered });
  } finally {
    span.setAttribute("inputs.count", delivered.length);
  }
}

/** Closed sessions take nothing; an idle one only when waking is allowed and something wakes it. */
function mayDeliver(state: SessionState, queued: readonly Input[], wake: boolean): boolean {
  if (state === "closed") return false;
  if (state === "idle") return wake && queued.some((i) => wakes(i.class));
  return true;
}

async function recordDelivered(
  deps: InputDeliveryDeps,
  input: Input,
  s: SessionId,
  result: DeliverResult,
): Promise<Result<boolean, DeliveryError>> {
  try {
    const { value } = await transact(deps.db, deps.clock, (uow: InputsUnit) =>
      reposFor(deps.repos, uow).inputs.markDelivered(input.id, s, result, deps.clock.now()),
    );
    return ok(value);
  } catch (error) {
    deps.logger.warn("input delivery recording failed", {
      sessionId: s,
      inputId: input.id,
      error,
    });
    return err(
      domainError("store-failed", `could not record delivery of ${input.id}`, {
        inputId: input.id,
        sessionId: s,
      }),
    );
  }
}
