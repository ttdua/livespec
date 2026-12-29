import type {
  AgentSessionErrorCode,
  Async,
  AgentSessionPort,
  DeliverResult,
  DomainError,
  InputId,
  Result,
  SessionId,
} from "@livespec/contracts";
import type { Input } from "../domain/values.ts";
import type { InputsDeps } from "./deps.ts";
import { deliverQueued } from "./deliver.ts";
import { watchReads } from "./read-tracking.ts";
import { requeueDelivered } from "./requeue.ts";
import { transferUnread, type TransferOptions } from "./transfer.ts";
import { createSessionChains } from "./session-chain.ts";

export type DeliveryError = DomainError<AgentSessionErrorCode | "store-failed">;

export type DeliveryReport = {
  readonly delivered: readonly { inputId: InputId; result: DeliverResult }[];
};

export type InputDeliveryDeps = InputsDeps & { readonly port: AgentSessionPort };

/** Port side of the queue: hands Inputs to agent sessions and records what they read. */
export type InputDelivery = {
  /**
   * With `holdAt`, hands only the queued Inputs before that Input; an Input not queued for `s` is
   * ignored. `proceed` is asked before each Input is handed: `false` ends the delivery without an
   * error, leaving that Input and every later one `queued`.
   */
  deliver(
    s: SessionId,
    opts: { wake: boolean; holdAt?: InputId; proceed?: (input: Input) => Promise<boolean> },
  ): Promise<Result<DeliveryReport, DeliveryError>>;
  /** Records reads from the session's updates until the returned function is called. */
  watch(s: SessionId): () => void;
  /** Moves the unread Inputs of `from` to its replacement `to` as `queued`; returns their ids. */
  transfer(
    from: SessionId,
    to: SessionId,
    opts?: TransferOptions,
  ): Async<readonly InputId[], "same-session">;
  /** Sets the `delivered` unread Inputs of a resumed session back to `queued`. */
  requeue(s: SessionId): Promise<Result<readonly InputId[], DomainError<"store-failed">>>;
  /** Resolves once the work queued on the session's chain, read updates included, has run and published. */
  settled(s: SessionId): Promise<void>;
};

/** Publishes still running per session, so `settled` can wait for them (design D5). */
export type PendingPublishes = {
  track(s: SessionId, p: Promise<void>): void;
  /** Awaits the publishes pending now; later ones are not waited for. */
  settled(s: SessionId): Promise<void>;
};

function createPendingPublishes(): PendingPublishes {
  const pending = new Map<SessionId, Set<Promise<void>>>();
  return {
    track(s, p) {
      const set = pending.get(s) ?? new Set<Promise<void>>();
      pending.set(s, set);
      set.add(p);
      const release = () => {
        set.delete(p);
        if (set.size === 0 && pending.get(s) === set) pending.delete(s);
      };
      void p.then(release, release);
    },
    async settled(s) {
      const set = pending.get(s);
      if (set !== undefined) await Promise.allSettled(set);
    },
  };
}

export function createInputDelivery(deps: InputDeliveryDeps): InputDelivery {
  const chains = createSessionChains();
  const pending = createPendingPublishes();
  return {
    deliver: (s, opts) => deliverQueued(deps, chains, s, opts),
    watch: (s) => watchReads(deps, chains, pending, s),
    transfer: (from, to, opts) => transferUnread(deps, chains, from, to, opts),
    requeue: (s) => requeueDelivered(deps, chains, s),
    settled: (s) => chains.run([s], async () => undefined).then(() => pending.settled(s)),
  };
}
