import { error } from "@sveltejs/kit";
import { getRequestEvent, query } from "$app/server";
import { parseId } from "@livespec/contracts";
import { requestIdSchema } from "#lib/features/requests/domain.ts";
import { DefineGateToken } from "#lib/server/composition/tokens.ts";

const notFound = (): never => error(404, "Define gate not found");

/** The content of a Define gate; 404 for an unknown request and one of another kind. */
export const getDefineGate = query(requestIdSchema, async (raw) => {
  const id = parseId("request", raw);
  if (!id.ok) return notFound();
  const views = getRequestEvent().locals.scope.resolve(DefineGateToken);
  return (await views.view(id.value)) ?? notFound();
});
