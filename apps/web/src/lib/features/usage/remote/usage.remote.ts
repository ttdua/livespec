import { getRequestEvent, query } from "$app/server";
import {
  ChangesToken,
  ClockToken,
  ProjectsToken,
  UsageReportsToken,
} from "#lib/server/composition/tokens.ts";
import { errorFromDomain } from "#lib/server/remote/domain-error.ts";
import { changeCostRefSchema } from "../schemas/change-cost.schema.ts";
import {
  costsArgSchema,
  scopesArgSchema,
  workflowArgSchema,
} from "../schemas/usage-query.schema.ts";
import { changeCosts } from "../server/change-costs.service.ts";
import { costsQuery } from "../server/costs-query.service.ts";
import { usageScopes } from "../server/scopes.service.ts";
import { changeCostBreakdown, workflowQuery } from "../server/workflow.service.ts";

const INVALID_QUERY_STATUS = { "invalid-query": 400 };

const scope = () => getRequestEvent().locals.scope;

export const getUsageCosts = query(costsArgSchema, async (arg) => {
  const q = costsQuery(arg, scope().resolve(ClockToken).now());
  if (!q.ok) errorFromDomain(q.error, INVALID_QUERY_STATUS);
  const result = await scope().resolve(UsageReportsToken).costs(q.value);
  if (!result.ok) errorFromDomain(result.error, INVALID_QUERY_STATUS);
  return result.value;
});

export const getWorkflowMetrics = query(workflowArgSchema, async (arg) => {
  const q = await workflowQuery(
    arg,
    scope().resolve(ClockToken).now(),
    scope().resolve(ProjectsToken),
  );
  if (!q.ok) errorFromDomain(q.error, INVALID_QUERY_STATUS);
  const result = await scope().resolve(UsageReportsToken).workflow(q.value);
  if (!result.ok) errorFromDomain(result.error, INVALID_QUERY_STATUS);
  return result.value;
});

export const getUsageScopes = query(scopesArgSchema, async ({ projectId }) =>
  usageScopes(scope().resolve(ProjectsToken), scope().resolve(ChangesToken), projectId),
);

export const getChangeCost = query.batch(changeCostRefSchema, async (refs) => {
  const lookup = await changeCosts(
    scope().resolve(UsageReportsToken),
    refs,
    scope().resolve(ClockToken).now(),
  );
  if (!lookup.ok) errorFromDomain(lookup.error, INVALID_QUERY_STATUS);
  return lookup.value;
});

export const getChangeCostBreakdown = query(changeCostRefSchema, async (ref) => {
  const result = await changeCostBreakdown(
    scope().resolve(UsageReportsToken),
    ref,
    scope().resolve(ClockToken).now(),
  );
  if (!result.ok) errorFromDomain(result.error, INVALID_QUERY_STATUS);
  return result.value;
});
