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
import { traced } from "@livespec/contracts/app";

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
  const fail = failureFor(deps, s);
  const state = await fail.port(() => deps.port.state(s));
  if (!state.ok) return state;
  const queued = await fail.store(async () =>
    ok(await deps.repos(deps.db).inputs.listBySession(s, ["queued"])),
  );
  if (!queued.ok) return queued;
  if (!mayDeliver(state.value, queued.value, opts.wake)) return ok({ delivered: [] });
  const delivered: Delivered[] = [];
  try {
    for (const input of queued.value) {
      const sent = await fail.port(() =>
        deps.port.deliver(s, { inputId: input.id, text: input.text }),
      );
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

function recordDelivered(
  deps: InputDeliveryDeps,
  input: Input,
  s: SessionId,
  result: DeliverResult,
): Promise<Result<boolean, DeliveryError>> {
  return failureFor(deps, s, input).store(async () => {
    const { value } = await transact(deps.db, deps.clock, (uow: InputsUnit) =>
      reposFor(deps.repos, uow).inputs.markDelivered(input.id, s, result, deps.clock.now()),
    );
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
