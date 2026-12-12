import { isRecord } from "@livespec/contracts";
import type { Scope, ScopeLevel } from "@livespec/di";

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
  resolve<T>(): T {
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

export interface TimerHooks {
  /** Timers created and not yet fired or cleared, among those `track` selected. */
  readonly live: Set<unknown>;
  restore(): void;
}

/**
 * Replaces `setTimeout`/`clearTimeout`: `delay` rewrites a timer's delay, `track` selects the timers
 * recorded in `live`.
 */
export function hookTimers(
  opts: {
    delay?: (ms: number | undefined) => number | undefined;
    track?: (ms?: number) => boolean;
  } = {},
): TimerHooks {
  const realSet = globalThis.setTimeout;
  const realClear = globalThis.clearTimeout;
  const live = new Set<unknown>();
  const patched = (fn: () => void, ms?: number): ReturnType<typeof setTimeout> => {
    const id: ReturnType<typeof setTimeout> = realSet(
      () => {
        live.delete(id);
        fn();
      },
      opts.delay?.(ms) ?? ms,
    );
    if (opts.track?.(ms) ?? true) live.add(id);
    return id;
  };
  // TypeScript limitation: `typeof setTimeout` is an overloaded declaration (DOM + Node + Bun) that
  // no single arrow function satisfies.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- overloaded global, see above
  globalThis.setTimeout = patched as unknown as typeof setTimeout;
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- overloaded global, see above
  globalThis.clearTimeout = ((id?: Parameters<typeof clearTimeout>[0]) => {
    live.delete(id);
    realClear(id);
  }) as typeof clearTimeout;
  return {
    live,
    restore() {
      globalThis.setTimeout = realSet;
      globalThis.clearTimeout = realClear;
    },
  };
}

/** A `fetch` stand-in answering every call with `respond()` and recording each call as a `Request`. */
export function stubFetch(respond: () => Response): {
  fetch: typeof fetch;
  requests: Request[];
} {
  const requests: Request[] = [];
  const stub = Object.assign(
    async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
      requests.push(new Request(input, init));
      return respond();
    },
    { preconnect: () => {} },
  ) satisfies typeof fetch;
  return { fetch: stub, requests };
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

/** A finite number stored under `key` (a timestamp, say); fails the test otherwise. */
export function numberAt(source: unknown, key: string): number {
  const value = isRecord(source) ? Number(source[key]) : Number.NaN;
  if (!Number.isFinite(value)) throw new Error(`expected a numeric ${key}`);
  return value;
}
