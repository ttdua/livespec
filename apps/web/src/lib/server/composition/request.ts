import type { Scope } from "@livespec/di";
import { WebTelemetryToken } from "./tokens.ts";

/** The slice of kit's RequestEvent the handle needs; keeps this file free of `App.Locals`. */
export interface RequestEventLike {
  locals: { scope?: Scope };
  request: Request;
  route: { id: string | null };
}

/** The slice of kit's `ResolveOptions` the handle sets. */
export interface ResolveOptions {
  transformPageChunk?: (input: { html: string; done: boolean }) => string | undefined;
}

const TELEMETRY_PLACEHOLDER = "%livespec.telemetry%";

/** Status of a kit `Response`; anything else (test doubles) counts as 200. */
const statusOf = (result: unknown): number => (result instanceof Response ? result.status : 200);

/**
 * Builds a `handle` that gives every request its own `request` scope, disposed after the response,
 * and runs `resolve` inside the request span of the bound web telemetry.
 */
export function createHandle(getApp: () => Scope | Promise<Scope>) {
  return async <E extends RequestEventLike, R>(input: {
    event: E;
    resolve: (event: E, opts?: ResolveOptions) => R | Promise<R>;
  }): Promise<R> => {
    const scope = (await getApp()).createScope("request");
    const { event } = input;
    event.locals.scope = scope;
    let result: R;
    try {
      const web = scope.resolve(WebTelemetryToken);
      result = await web.traceRequest(
        event.request,
        event.route.id,
        // The head is computed inside the span; the chunk transform may run after it ends.
        async (pageHead) =>
          input.resolve(event, {
            // A replacer function inserts the head literally (no `$&` patterns).
            transformPageChunk: ({ html }) => html.replace(TELEMETRY_PLACEHOLDER, () => pageHead),
          }),
        statusOf,
      );
    } catch (error) {
      // The handler error wins; a disposal failure here has no logger to go to and must not mask it.
      await scope.dispose().catch(() => undefined);
      throw error;
    }
    await scope.dispose();
    return result;
  };
}
