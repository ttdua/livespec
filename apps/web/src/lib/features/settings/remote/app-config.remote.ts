import { form, getRequestEvent, query } from "$app/server";
import { ConfigSettingsToken } from "#lib/server/composition/tokens.ts";
import { appConfigFormSchema } from "../schemas/app-config.schema.ts";
import { appConfigView, saveAppConfig as writeAppConfig } from "../server/app-config.service.ts";
import { invalidIssues } from "./invalid-issues.ts";

const settings = () => getRequestEvent().locals.scope.resolve(ConfigSettingsToken);

export const getAppConfig = query(async () => appConfigView(settings()));

export const saveAppConfig = form(appConfigFormSchema, async (data) => {
  const saved = await writeAppConfig(settings(), data);
  if (!saved.ok) invalidIssues(saved.error);
  getAppConfig().set(saved.value);
  return { saved: true };
});
