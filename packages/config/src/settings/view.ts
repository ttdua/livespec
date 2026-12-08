import type { AppConfig, Scalar } from "../app-config.ts";
import { FIELDS, fieldPath, type Field, type SettingField } from "../fields.ts";
import { deepFreeze } from "../freeze.ts";
import { resolveSetting, type SettingLayers } from "../merge.ts";
import type { SettingView, SettingsView } from "./types.ts";

type NamedField = Field & { readonly name: SettingField };

const NAMED_FIELDS = FIELDS.filter((f): f is NamedField => f.name !== undefined);

function viewOf(field: NamedField, layers: SettingLayers, base: AppConfig): SettingView {
  const { value, source } = resolveSetting(field, layers, base);
  const common = {
    field: field.name,
    path: fieldPath(field),
    source,
    editable: source === "file" || source === "default",
  };
  if (field.secret) return { ...common, secret: true, set: value !== undefined };
  return { ...common, secret: false, value: (value ?? null) as Scalar | null };
}

/** Builds the browser-safe settings view from the process and file layers. */
export function buildSettingsView(layers: SettingLayers, base: AppConfig): SettingsView {
  const entries = NAMED_FIELDS.map((field) => [field.name, viewOf(field, layers, base)] as const);
  return deepFreeze(Object.fromEntries(entries) as SettingsView);
}
