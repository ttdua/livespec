import type { SystemOneTransport } from "../../src/server/system-one-client.ts";

export type ScriptedResponse = Response | Error | "stall";

export type ScriptedTransport = SystemOneTransport & {
  /** Queues a response for the next unanswered call: a `Response`, an `Error` to reject with, or `"stall"`. */
  enqueue(...responses: ScriptedResponse[]): void;
  /** Number of `fetch` calls made so far. */
  readonly calls: number;
  /** The `url` of each call, in order. */
  readonly urls: readonly string[];
};

/**
 * A `SystemOneTransport` answering from a queue. A stalled call never settles by itself and
 * rejects with an `AbortError` once its signal aborts. An empty queue rejects the call.
 */
export function scriptedTransport(...initial: ScriptedResponse[]): ScriptedTransport {
  const queue: ScriptedResponse[] = [...initial];
  const urls: string[] = [];
  return {
    enqueue: (...responses) => void queue.push(...responses),
    get calls() {
      return urls.length;
    },
    urls,
    fetch(url, init) {
      urls.push(url);
      const next = queue.shift();
      if (next === undefined) return Promise.reject(new Error("scripted transport: queue empty"));
      if (next instanceof Error) return Promise.reject(next);
      if (next !== "stall") return Promise.resolve(next);
      return new Promise<Response>((_resolve, reject) => {
        const abort = () => reject(new DOMException("aborted", "AbortError"));
        if (init.signal?.aborted === true) abort();
        else init.signal?.addEventListener("abort", abort, { once: true });
      });
    },
  };
}
