import type { CostsQuery } from "@livespec/usage";
import { windowRange } from "../domain.ts";
import type { CostsArg } from "../schemas/usage-query.schema.ts";
import { filterIds } from "./query-filters.ts";

/** The costs query of a window argument; both filters are passed through. */
export const costsQuery = (arg: CostsArg, now: Date): CostsQuery => ({
  ...windowRange(arg.window, now),
  ...filterIds(arg),
  groupBy: arg.groupBy,
  timeZone: arg.timeZone,
  ...(arg.stackBy === undefined ? {} : { stackBy: arg.stackBy }),
});
