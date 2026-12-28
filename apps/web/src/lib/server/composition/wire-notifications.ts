import type { Registry } from "@livespec/di";
import { singleton } from "@livespec/di";
import {
  waitingAttention,
  waitingRequestsOf,
} from "#lib/features/notifications/server/attention.ts";
import type { AttentionSource } from "#lib/features/shell/server/attention.ts";
import type { WaitingRequests } from "#lib/features/notifications/server/ports.ts";
import { AttentionSourceToken, RequestsToken, WaitingRequestsToken } from "./tokens.ts";

export type NotificationAdapters = {
  /** Absent → the requests service's waiting requests. */
  waitingRequests?: WaitingRequests;
  /** Dev seam wrapping the waiting requests; absent (and absent in the binary) → the plain source. */
  decorateWaitingRequests?: (real: WaitingRequests) => WaitingRequests;
  /** Dev seam wrapping the attention count; absent (and absent in the binary) → the plain count. */
  decorateAttention?: (real: AttentionSource) => AttentionSource;
};

/** Binds the waiting requests and the waiting attention source. */
export function bindNotifications(
  registry: Registry,
  a: NotificationAdapters & { attention?: AttentionSource },
): Registry {
  return registry
    .bind(
      WaitingRequestsToken,
      singleton((r) => {
        const waiting = a.waitingRequests ?? waitingRequestsOf(r.resolve(RequestsToken));
        return a.decorateWaitingRequests?.(waiting) ?? waiting;
      }),
    )
    .bind(
      AttentionSourceToken,
      singleton((r) => {
        const attention = a.attention ?? waitingAttention(r.resolve(WaitingRequestsToken));
        return a.decorateAttention?.(attention) ?? attention;
      }),
    );
}
