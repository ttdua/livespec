import { ok, type DomainError, type Result } from "@livespec/contracts";
import type { CostsQuery } from "@livespec/usage";
import { windowRange } from "../domain.ts";
import type { CostsArg } from "../schemas/usage-query.schema.ts";
import { filterIds } from "./query-filters.ts";

/** The costs query of a window argument; both filters are passed through, a malformed id is refused. */
export function costsQuery(
  arg: CostsArg,
  now: Date,
): Result<CostsQuery, DomainError<"invalid-query">> {
  const filters = filterIds(arg);
  if (!filters.ok) return filters;
  return ok({
    ...windowRange(arg.window, now),
    ...filters.value,
    groupBy: arg.groupBy,
    timeZone: arg.timeZone,
    ...(arg.stackBy === undefined ? {} : { stackBy: arg.stackBy }),
  });
}
