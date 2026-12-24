import { domainError, type DomainError, type ForgeErrorCode } from "@livespec/contracts";
import * as v from "valibot";

export const GraphqlErrorSchema = v.object({
  type: v.optional(v.string()),
  path: v.optional(v.array(v.union([v.string(), v.number()]))),
});

/** One entry of the `errors` of a GraphQL answer. */
export type GraphqlError = {
  readonly type?: string | undefined;
  readonly path?: readonly (string | number)[] | undefined;
};

/** A `NOT_FOUND` on an aliased field of the repository, not on the repository itself. */
const isUnknownItem = ({ type, path }: GraphqlError): boolean =>
  type === "NOT_FOUND" && path?.length === 2 && path[0] === "repository";

function codeOf({ type, path }: GraphqlError): ForgeErrorCode {
  if (type === "NOT_FOUND" && path?.length === 1 && path[0] === "repository") return "not-found";
  if (type === "RATE_LIMITED" || type === "RATE_LIMIT") return "rate-limited";
  if (type === "FORBIDDEN" || type === "INSUFFICIENT_SCOPES") return "unauthorized";
  return "unavailable";
}

/**
 * The failure the errors of an answer stand for; unknown item numbers are not a failure. The
 * message names the error's type when it has one.
 */
export function graphqlFailure(
  op: string,
  errors: readonly GraphqlError[],
): DomainError<ForgeErrorCode> | undefined {
  const error = errors.find((e) => !isUnknownItem(e));
  if (error === undefined) return undefined;
  const ofType = error.type === undefined ? "" : ` of type ${error.type}`;
  return domainError(codeOf(error), `GitHub ${op} answered a GraphQL error${ofType}`);
}
