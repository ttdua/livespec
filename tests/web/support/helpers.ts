import { isRecord } from "@livespec/contracts";
import type { Scope, ScopeLevel } from "@livespec/di";
import type { TimerHandle, Timers } from "@livespec/contracts";
import { systemTimers } from "@livespec/contracts/system";

/** Narrows a value a test knows is present; throws a readable failure instead of using `!`. */
export function defined<T>(value: T | null | undefined, what = "value"): T {
  if (value === null || value === undefined) throw new Error(`expected ${what} to be defined`);
  return value;
}

let stub: Bun.Server<undefined> | undefined;

/** A real, idle Bun server, for handlers that take the `Bun.Server` argument but never use it. */
export function stubServer(): Bun.Server<undefined> {
  stub ??= Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response() });
  stub.unref();
  return stub;
}

/** A scope whose only working member is `dispose`; every other member fails loudly. */
export class DisposeOnlyScope implements Scope {
  readonly level: ScopeLevel = "app";
  readonly #onDispose: () => void;
  constructor(onDispose: () => void) {
    this.#onDispose = onDispose;
  }
  resolve(): never {
    throw new Error("DisposeOnlyScope cannot resolve");
  }
  createScope(): Scope {
    throw new Error("DisposeOnlyScope cannot create scopes");
  }
  async dispose(): Promise<void> {
    this.#onDispose();
  }
  async [Symbol.asyncDispose](): Promise<void> {
    await this.dispose();
  }
}

export interface TrackedTimers extends Timers {
  /** Timers created and not yet fired or cleared, among those `track` selected. */
  readonly live: Set<TimerHandle>;
}

/**
 * Real timers that `delay` can shorten and that record the ones `track` selects in `live`;
 * injected where the code takes `Timers`.
 */
export function trackTimers(
  opts: {
    delay?: (ms: number) => number;
    track?: (ms: number) => boolean;
  } = {},
): TrackedTimers {
  const live = new Set<TimerHandle>();
  return {
    live,
    setTimeout(fn, ms) {
      const id = systemTimers.setTimeout(
        () => {
          live.delete(id);
          fn();
        },
        opts.delay?.(ms) ?? ms,
      );
      if (opts.track?.(ms) ?? true) live.add(id);
      return id;
    },
    clearTimeout(id) {
      if (id !== undefined) live.delete(id);
      systemTimers.clearTimeout(id);
    },
  };
}

/** A `fetch` stand-in answering every call with `respond()` and recording each call as a `Request`. */
export function stubFetch(respond: () => Response): {
  fetch: typeof fetch;
  requests: Request[];
} {
  const requests: Request[] = [];
  const fake = Object.assign(
    async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
      requests.push(new Request(input, init));
      return respond();
    },
    { preconnect: () => {} },
  ) satisfies typeof fetch;
  return { fetch: fake, requests };
}

/** The request scope the handle put on `locals`; fails the test if the handle did not set it. */
export function requestScope(event: { locals: { scope?: Scope } }): Scope {
  return defined(event.locals.scope, "request scope on locals");
}

/** The response body stream; fails the test when the response has none. */
export function bodyOf(response: Response): ReadableStream<Uint8Array> {
  return defined(response.body, "response body");
}

/** The object stored under `key`, or an empty one. */
export function recordAt(
  source: Readonly<Record<string, unknown>>,
  key: string,
): Readonly<Record<string, unknown>> {
  const value = source[key];
  return isRecord(value) ? value : {};
}

/** The array stored under `key`, or an empty one. */
export function arrayAt(source: Readonly<Record<string, unknown>>, key: string): unknown[] {
  const value = source[key];
  return Array.isArray(value) ? value : [];
}

/** Parses JSON that must be an object. */
export function parseRecord(text: string): Readonly<Record<string, unknown>> {
  const value: unknown = JSON.parse(text);
  if (!isRecord(value)) throw new Error("expected a JSON object");
  return value;
}

/** The JSON object a response carries; fails the test for any other body. */
export async function jsonRecord(response: Response): Promise<Readonly<Record<string, unknown>>> {
  return parseRecord(await response.text());
}

/** A finite number stored under `key` (a timestamp, say); fails the test otherwise. */
export function numberAt(source: unknown, key: string): number {
  const value = isRecord(source) ? source[key] : undefined;
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`expected a numeric ${key}`);
  }
  return value;
}
