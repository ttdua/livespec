import { ConfigError, type ConfigSettings, type SettingsView } from "@livespec/config";
import { err, ok, type Result } from "@livespec/contracts";
import type { AppConfigForm } from "../schemas/app-config.schema.ts";
import type { FormIssue } from "../domain/messages.ts";

const FIELDS = ["_dsn", "environment", "tracesSampleRate", "logs", "level"] as const;

export type AppConfigFields = Pick<SettingsView, (typeof FIELDS)[number]>;
export type AppConfigView =
  | { readonly status: "ok"; readonly fields: AppConfigFields }
  | { readonly status: "unreadable"; readonly message: string };

const fieldsOf = (view: SettingsView): AppConfigFields => ({
  _dsn: view._dsn,
  environment: view.environment,
  tracesSampleRate: view.tracesSampleRate,
  logs: view.logs,
  level: view.level,
});

/** The five shown fields; an unreadable `config.toml` becomes its `config.toml:` message. */
export async function appConfigView(
  settings: Pick<ConfigSettings, "readSettingsView">,
): Promise<AppConfigView> {
  try {
    return { status: "ok", fields: fieldsOf(await settings.readSettingsView()) };
  } catch (error) {
    if (error instanceof ConfigError) return { status: "unreadable", message: error.message };
    throw error;
  }
}

/**
 * Maps the form to a settings patch (design D9b). Every submitted field is passed, so a changed
 * read-only field is refused by the service on that field. An empty `_dsn` keeps it, `clearDsn`
 * removes it; an empty non-secret text field removes the file value when it comes from the file
 * and is omitted otherwise.
 */
export function configPatchOf(
  form: AppConfigForm,
  view: AppConfigFields,
): Record<string, string | number | boolean | null> {
  const patch: Record<string, string | number | boolean | null> = {};
  if (form.clearDsn === true) patch["_dsn"] = null;
  else if (form._dsn !== undefined && form._dsn !== "") patch["_dsn"] = form._dsn;
  if (form.environment !== undefined) {
    if (form.environment !== "") patch["environment"] = form.environment;
    else if (view.environment.source === "file") patch["environment"] = null;
  }
  if (form.level !== undefined && form.level !== "") patch["level"] = form.level;
  if (form.tracesSampleRate !== undefined) patch["tracesSampleRate"] = form.tracesSampleRate;
  if (form.logs !== undefined) patch["logs"] = form.logs === "true";
  return patch;
}

/** Writes the form; a refusal becomes issues on the field the service names, else form-level. */
export async function saveAppConfig(
  settings: ConfigSettings,
  form: AppConfigForm,
): Promise<Result<AppConfigView, FormIssue[]>> {
  const read = await appConfigView(settings);
  if (read.status === "unreadable") return err([{ path: [], message: read.message }]);
  const current = read.fields;
  let written: Awaited<ReturnType<ConfigSettings["writeSettings"]>>;
  try {
    written = await settings.writeSettings(configPatchOf(form, current));
  } catch (error) {
    if (error instanceof ConfigError) return err([{ path: [], message: error.message }]);
    throw error;
  }
  if (!written.ok) {
    return err(
      written.error.map(({ field, message }) => ({
        path: field === undefined ? [] : [field],
        message,
      })),
    );
  }
  return ok({ status: "ok", fields: fieldsOf(written.value) });
}
