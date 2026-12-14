import { form, getRequestEvent, query } from "$app/server";
import { UsageSettingsToken } from "#lib/server/composition/tokens.ts";
import { invalidFromDomain } from "#lib/server/remote/domain-error.ts";
import { retentionFormSchema } from "../schemas/retention.schema.ts";

const settings = () => getRequestEvent().locals.scope.resolve(UsageSettingsToken);

export const getUsageSettings = query(async () => settings().get());

export const updateRetention = form(
  retentionFormSchema,
  async ({ expectedVersion, retentionDays }) => {
    const result = await settings().update(expectedVersion, { retentionDays });
    if (!result.ok) invalidFromDomain(result.error);
    getUsageSettings().set(result.value);
  },
);
