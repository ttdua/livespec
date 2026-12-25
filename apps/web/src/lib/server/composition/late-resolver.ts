import type { Resolver } from "@livespec/di";

/** A resolver usable once `attach` was called with the built scope. */
export type LateResolver = Resolver & { attach(scope: Resolver): void };

/**
 * Lets two services that use each other after they are built resolve one another on first use. A
 * factory's own resolver refuses that as a cycle, whichever of the two was resolved first.
 */
export function lateResolver(): LateResolver {
  let scope: Resolver | undefined;
  return {
    attach(built) {
      scope = built;
    },
    resolve(token) {
      if (scope === undefined) throw new Error("the application is not wired yet");
      return scope.resolve(token);
    },
  };
}
