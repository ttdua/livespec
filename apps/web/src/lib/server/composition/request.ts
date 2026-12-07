import type { Scope } from "@livespec/di";

/** The slice of kit's RequestEvent the handle needs; keeps this file free of `App.Locals`. */
export interface RequestEventLike {
  locals: { scope?: Scope };
}

/** Builds a `handle` that gives every request its own `request` scope, disposed after the response. */
export function createHandle(getApp: () => Scope | Promise<Scope>) {
  return async <E extends RequestEventLike, R>(input: {
    event: E;
    resolve: (event: E) => R | Promise<R>;
  }): Promise<R> => {
    const scope = (await getApp()).createScope("request");
    input.event.locals.scope = scope;
    let result: R;
    try {
      result = await input.resolve(input.event);
    } catch (error) {
      // The handler error wins; a disposal failure here has no logger to go to and must not mask it.
      await scope.dispose().catch(() => undefined);
      throw error;
    }
    await scope.dispose();
    return result;
  };
}
