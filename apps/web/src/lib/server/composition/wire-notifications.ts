import type { Registry, Resolver } from "@livespec/di";
import { singleton } from "@livespec/di";
import {
  waitingAttention,
  waitingRequestsOf,
} from "#lib/features/notifications/server/attention.ts";
import { createBrowserFeeds } from "#lib/features/notifications/server/browser-feeds.ts";
import { startDesktopNotifications } from "#lib/features/notifications/server/desktop-notifications.ts";
import { silentNotifier } from "#lib/features/notifications/server/desktop-notifier.ts";
import type { AttentionSource } from "#lib/features/shell/server/attention.ts";
import type { DesktopNotifier, WaitingRequests } from "#lib/features/notifications/server/ports.ts";
import {
  noSystemProblems,
  type SystemProblemFeed,
} from "#lib/features/notifications/server/system-problems.ts";
import {
  AttentionSourceToken,
  BrowserFeedsToken,
  DesktopNotificationsToken,
  DesktopNotifierToken,
  EventBusToken,
  LoggerToken,
  McpOriginToken,
  ProjectsToken,
  RequestsToken,
  SystemProblemFeedToken,
  WaitingRequestsToken,
} from "./tokens.ts";

export type NotificationAdapters = {
  /** Absent → the requests service's waiting requests. */
  waitingRequests?: WaitingRequests;
  /** Dev seam wrapping the waiting requests; absent (and absent in the binary) → the plain source. */
  decorateWaitingRequests?: (real: WaitingRequests) => WaitingRequests;
  /** Dev seam wrapping the attention count; absent (and absent in the binary) → the plain count. */
  decorateAttention?: (real: AttentionSource) => AttentionSource;
  /** Absent → the silent notifier. */
  desktopNotifier?: DesktopNotifier;
  /** Absent → `noSystemProblems`. */
  systemProblems?: SystemProblemFeed;
};

/** Binds the notifications ports, the desktop service and the waiting attention source. */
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
    )
    .bind(
      BrowserFeedsToken,
      singleton(() => createBrowserFeeds()),
    )
    .bind(
      SystemProblemFeedToken,
      singleton(() => a.systemProblems ?? noSystemProblems),
    )
    .bind(
      DesktopNotifierToken,
      singleton(() => a.desktopNotifier ?? silentNotifier),
    )
    .bind(
      DesktopNotificationsToken,
      singleton(
        (r) => {
          const started = startDesktopNotifications({
            bus: r.resolve(EventBusToken),
            waiting: r.resolve(WaitingRequestsToken),
            projects: r.resolve(ProjectsToken),
            feeds: r.resolve(BrowserFeedsToken),
            problems: r.resolve(SystemProblemFeedToken),
            notifier: r.resolve(DesktopNotifierToken),
            origin: r.resolve(McpOriginToken),
            logger: r.resolve(LoggerToken),
          });
          const service: { ready: Promise<void>; stop(): void } = {
            ready: started.then(() => undefined),
            stop() {
              void started.then(
                (s) => s.stop(),
                () => undefined,
              );
            },
          };
          return service;
        },
        { dispose: (service) => service.stop() },
      ),
    );
}

/** Starts the desktop notification service; an app-start step after `startRequests`. */
export async function startNotifications(r: Resolver): Promise<void> {
  await r.resolve(DesktopNotificationsToken).ready;
}
