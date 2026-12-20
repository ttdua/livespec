import type { FetchHandler } from "./guard";
import type { TimerHandle, Timers } from "@livespec/contracts";
import { systemTimers } from "@livespec/contracts/system";

/** Quiet time after which a live stream gets a `: heartbeat` comment. */
export const HEARTBEAT_INTERVAL_MS = 15_000;

/** The wrapper assumes the source emits whole SSE events per chunk (Kit does). */
const HEARTBEAT = new TextEncoder().encode(": heartbeat\n\n");
const EVENT_STREAM = "text/event-stream";

type Chunk = Awaited<ReturnType<ReadableStreamDefaultReader<Uint8Array>["read"]>>;
const IDLE = Symbol("idle");

function isEventStream(response: Response): boolean {
  return (response.headers.get("content-type") ?? "").toLowerCase().startsWith(EVENT_STREAM);
}

/** Passes chunks through untouched and enqueues a heartbeat whenever `intervalMs` pass without one. */
function heartbeatBody(source: ReadableStream<Uint8Array>, intervalMs: number, timers: Timers) {
  const reader = source.getReader();
  let timer: TimerHandle | undefined;
  let pending: Promise<Chunk> | undefined;
  let cancelled = false;
  const stopTimer = () => {
    timers.clearTimeout(timer);
    timer = undefined;
  };
  const idle = () =>
    new Promise<typeof IDLE>((resolve) => {
      timer = timers.setTimeout(() => resolve(IDLE), intervalMs);
    });

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      pending ??= reader.read();
      let outcome: Chunk | typeof IDLE;
      try {
        outcome = await Promise.race([pending, idle()]);
      } catch (error) {
        pending = undefined;
        if (!cancelled) controller.error(error);
        return;
      } finally {
        stopTimer();
      }
      if (cancelled) return;
      if (outcome === IDLE) return controller.enqueue(HEARTBEAT.slice());
      pending = undefined;
      if (outcome.done) controller.close();
      else controller.enqueue(outcome.value);
    },
    cancel(reason) {
      cancelled = true;
      stopTimer();
      return reader.cancel(reason);
    },
  });
}

/** Keeps `text/event-stream` responses alive while idle; other responses pass through as they are. */
export function withStreamHeartbeat(
  handler: FetchHandler,
  opts: { intervalMs?: number; timers?: Timers } = {},
): FetchHandler {
  const intervalMs = opts.intervalMs ?? HEARTBEAT_INTERVAL_MS;
  const timers = opts.timers ?? systemTimers;
  return async (request, server) => {
    const response = await handler(request, server);
    if (!response.body || !isEventStream(response)) return response;
    return new Response(heartbeatBody(response.body, intervalMs, timers), {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
    });
  };
}
