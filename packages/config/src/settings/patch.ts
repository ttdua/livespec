import { err, ok, type Result } from "@livespec/contracts";
import type { ConfigPatch, Scalar } from "../app-config.ts";
import { FIELDS, SETTING_FIELDS, type Field, type SettingField } from "../fields.ts";
import type { SettingsIssue, SettingsPatch, SettingsView } from "./types.ts";

const isScalar = (value: unknown): value is Scalar =>
  typeof value === "string" || typeof value === "number" || typeof value === "boolean";

const isSettingField = (key: string): key is SettingField =>
  (SETTING_FIELDS as readonly string[]).includes(key);

function fieldNamed(name: SettingField): Field {
  const field = FIELDS.find((f) => f.name === name);
  if (!field) throw new Error(`no field named ${name}`);
  return field;
}

/** Decides one patch entry: a field to write, `"skip"`, or an issue. */
export function entryToPatch(
  key: string,
  value: unknown,
  view: SettingsView,
): Result<{ field: Field; value: Scalar | null } | "skip", SettingsIssue> {
  if (value === undefined) return ok("skip");
  if (!isSettingField(key)) return err({ message: "unknown setting" });
  const field = fieldNamed(key);
  const current = view[key];
  if (field.secret && value === "") return ok("skip");
  if (value !== null && !isScalar(value)) return err({ field: key, message: field.rule });
  if (value === null && current.source === "default") return ok("skip");
  if (!current.secret && current.value === value) return ok("skip");
  if (!current.editable) {
    return err({ field: key, message: `is set by ${current.source} and cannot be changed here` });
  }
  return ok({ field, value });
}

/** Maps a settings patch to a `config.toml` patch; collects every refused entry. */
export function toConfigPatch(
  patch: SettingsPatch,
  view: SettingsView,
): Result<ConfigPatch, SettingsIssue[]> {
  const issues: SettingsIssue[] = [];
  const configPatch: ConfigPatch = {};
  for (const [key, value] of Object.entries(patch)) {
    const entry = entryToPatch(key, value, view);
    if (!entry.ok) {
      issues.push(entry.error);
      continue;
    }
    if (entry.value === "skip") continue;
    const { field, value: next } = entry.value;
    // Named fields always have a fileKey (Task 1 invariant); this guard narrows the type.
    if (field.fileKey === undefined) continue;
    (configPatch[field.section] ??= {})[field.fileKey] = next;
  }
  return issues.length > 0 ? err(issues) : ok(configPatch);
}
