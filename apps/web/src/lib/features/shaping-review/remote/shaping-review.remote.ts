import { error } from "@sveltejs/kit";
import { getRequestEvent, query } from "$app/server";
import { parseId, type RequestId } from "@livespec/contracts";
import { requestIdSchema } from "#lib/features/requests/domain.ts";
import { ShapingReviewToken } from "#lib/server/composition/tokens.ts";
import { previewNamesSchema } from "../schemas/proposal.schema.ts";

const notFound = (): never => error(404, "Shaping review not found");

const requestIdOf = (raw: string): RequestId => {
  const id = parseId("request", raw);
  return id.ok ? id.value : notFound();
};

const reviews = () => getRequestEvent().locals.scope.resolve(ShapingReviewToken);

/** The content of a Shaping review; 404 for an unknown request and one of another kind. */
export const getShapingReview = query(requestIdSchema, async (raw) => {
  return (await reviews().view(requestIdOf(raw))) ?? notFound();
});

/** The final names of the edited changes, `null` when the edits cannot be approved. */
export const previewNames = query(previewNamesSchema, async ({ requestId, edits }) => {
  const names = await reviews().previewNames(requestIdOf(requestId), edits);
  return names === undefined ? notFound() : names;
});
