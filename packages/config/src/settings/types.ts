import type { Scalar } from "../app-config.ts";
import type { SettingField } from "../fields.ts";
import type { SettingSource } from "../merge.ts";

type SettingViewBase = Readonly<{
  field: SettingField;
  path: string;
  source: SettingSource;
  editable: boolean;
}>;

/** One settings field as the browser may see it. A secret carries no value. */
export type SettingView =
  | (SettingViewBase & Readonly<{ secret: false; value: Scalar | null }>)
  | (SettingViewBase & Readonly<{ secret: true; set: boolean }>);

export type SettingsView = Readonly<Record<SettingField, SettingView>>;

/** Typed values keyed by settings field name; `null` removes the setting. */
export type SettingsPatch = Partial<Record<SettingField, Scalar | null>>;

export type SettingsIssue = Readonly<{ field?: SettingField; message: string }>;
