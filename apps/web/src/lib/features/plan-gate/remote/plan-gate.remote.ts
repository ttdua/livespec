import { error } from "@sveltejs/kit";
import { getRequestEvent, query } from "$app/server";
import { parseId } from "@livespec/contracts";
import { requestIdSchema } from "#lib/features/requests/domain.ts";
import { PlanGateToken } from "#lib/server/composition/tokens.ts";

const notFound = (): never => error(404, "Plan gate not found");

/** The content of a Plan gate; 404 for an unknown request and one of another kind. */
export const getPlanGate = query(requestIdSchema, async (raw) => {
  const id = parseId("request", raw);
  if (!id.ok) return notFound();
  const views = getRequestEvent().locals.scope.resolve(PlanGateToken);
  return (await views.view(id.value)) ?? notFound();
});
