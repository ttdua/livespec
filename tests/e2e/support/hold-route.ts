import type { WebContext } from "@e2e-dev/web";

/** Response headers that describe the encoded upstream body, not the decoded one handed on. */
const ENCODING_HEADERS = new Set(["content-encoding", "content-length"]);

const remoteUrl = (name: string): RegExp => new RegExp(`/_app/remote/[^/]+/${name}(?![A-Za-z])`);

export interface Held {
  /** Resolves when the request is held. */
  reached: Promise<void>;
  release(): void;
}

/** Holds the next request of the remote `name`: the server gets it only after `release()`. */
export async function holdRequest(context: WebContext, name: string): Promise<Held> {
  const released = Promise.withResolvers<void>();
  const reached = Promise.withResolvers<void>();
  await context.route(
    remoteUrl(name),
    async (route) => {
      reached.resolve();
      await released.promise;
      await route.continue();
    },
    { times: 1 },
  );
  return { reached: reached.promise, release: () => released.resolve() };
}

/**
 * Holds the response of the next request of the remote `name`: the server handles the request at
 * once, the client gets the answer after `release()`. `reached` resolves when the request was
 * handled and is held, `delivered` when the answer was handed to the client. `beforeHandled` runs
 * while the request has not reached the server yet.
 */
export async function holdRoute(
  context: WebContext,
  name: string,
  beforeHandled?: () => Promise<unknown>,
): Promise<Held & { delivered: Promise<void> }> {
  const released = Promise.withResolvers<void>();
  const reached = Promise.withResolvers<void>();
  const delivered = Promise.withResolvers<void>();
  await context.route(
    remoteUrl(name),
    async (route) => {
      await beforeHandled?.();
      const response = await route.fetch();
      reached.resolve();
      await released.promise;
      const headers = Object.entries(response.headers).filter(([k]) => !ENCODING_HEADERS.has(k));
      await route.fulfill({
        status: response.status,
        headers: Object.fromEntries(headers),
        body: await response.body(),
      });
      delivered.resolve();
    },
    { times: 1 },
  );
  return {
    reached: reached.promise,
    delivered: delivered.promise,
    release: () => released.resolve(),
  };
}
