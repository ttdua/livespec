import type { Resolver } from "@livespec/di";
import { sqliteRequestRepositories, type InUnitDeps } from "@livespec/requests";
import { ClockToken, IdGeneratorToken, TracerToken } from "./tokens.ts";

/**
 * Deps to open a request inside another package's transaction; does not resolve the requests
 * service.
 */
export function requestUnitDepsOf(r: Resolver): InUnitDeps {
  return {
    repos: sqliteRequestRepositories,
    clock: r.resolve(ClockToken),
    ids: r.resolve(IdGeneratorToken),
    tracer: r.resolve(TracerToken),
  };
}
