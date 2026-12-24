import type { UpdateResult } from "@livespec/skills";
import type { DeniedFor, ServerTransport } from "@livespec/mcp-library";
import type { SettingView } from "@livespec/config";
import type { Effort, ModelTier } from "@livespec/contracts";
import type { CheckResult, KeyState, WorkerAgent } from "@livespec/model-pools";
import { ALREADY_UP_TO_DATE, ALLOWED, DSN_NOT_SET, DSN_SET, NOT_SET } from "./copy.ts";
import type { ModelValues, UnusedReason } from "./worker-pool.ts";

const HASH_PREFIX = 12;
const TIME_LENGTH = 19;
const DAEMON_PREFIX = "LIVESPEC_";

/** Shown limit of a skill or opt-in: the selection, or `all` when there is none. */
export const limitText = (selected: readonly string[] | null, all: string): string =>
  selected === null ? all : selected.join(", ");

/** What a deny list entry shows: `Allowed`, or the roles it is denied for. */
export function denialText(deniedFor: DeniedFor): string {
  if (deniedFor === null) return ALLOWED;
  return deniedFor === "all" ? "Denied for all roles" : `Denied for ${deniedFor.join(", ")}`;
}

export const shortHash = (hash: string): string => hash.slice(0, HASH_PREFIX);

/** `2026-12-14 10:30:00` in UTC, the same on the server and in the browser. */
export const formatTime = (time: Date | string): string =>
  new Date(time).toISOString().slice(0, TIME_LENGTH).replace("T", " ");

/** Lines of an update result: the unchanged message, or one line per non-empty change list. */
export function updateLines(result: UpdateResult): string[] {
  if (result.status === "already-up-to-date") return [ALREADY_UP_TO_DATE];
  const lists = [
    ["Added", result.added],
    ["Updated", result.updated],
    ["Orphaned", result.orphaned],
    ["Restored", result.restored],
  ] as const;
  return lists
    .filter(([, names]) => names.length > 0)
    .map(([label, names]) => `${label}: ${names.join(", ")}`);
}

export function transportSummary(transport: ServerTransport): string {
  return transport.kind === "stdio"
    ? [transport.command, ...transport.args].join(" ")
    : transport.url;
}

/** `Name: value` per line, the form of the headers text area. */
export const headerLines = (headers: Readonly<Record<string, string>>): string =>
  Object.entries(headers)
    .map(([name, value]) => `${name}: ${value}`)
    .join("\n");

/** Declared variable names that the daemon uses itself. */
export function daemonVariables(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith(DAEMON_PREFIX));
}

const SOURCE_NOTES: Readonly<Partial<Record<SettingView["source"], string>>> = {
  argv: "Set by command line",
  env: "Set by environment",
};

/** `Set by <source>` of a field that cannot be edited, else `undefined`. */
export const sourceNote = (view: SettingView): string | undefined =>
  view.editable ? undefined : SOURCE_NOTES[view.source];

export const dsnStatus = (view: SettingView): string =>
  view.secret && view.set ? DSN_SET : DSN_NOT_SET;

/** The text a plain field starts with; a secret has none. */
export const textOf = (view: SettingView): string =>
  view.secret || view.value === null ? "" : String(view.value);

export const numberOf = (view: SettingView): number | undefined => {
  const text = textOf(view);
  return text === "" ? undefined : Number(text);
};

/** The `Send logs` select value of a boolean setting. */
export const boolText = (view: SettingView): "true" | "false" =>
  !view.secret && view.value === false ? "false" : "true";

/** Version number of the pack's current version, from the pack list. */
export function currentVersionNumber(entry: {
  currentVersionId: string;
  versions: readonly { id: string; number: number }[];
}): number | undefined {
  return entry.versions.find((version) => version.id === entry.currentVersionId)?.number;
}

/** A runtime's last check: `ok` with the number of models it offers, or the failure it reported. */
export function checkText(check: CheckResult | null, models: number): string {
  if (check === null) return "not checked";
  if (!check.ok) return `${check.code}: ${check.message}`;
  return `ok · ${models} ${models === 1 ? "model" : "models"}`;
}

/** The command line a runtime is started with. */
export const commandLine = ({ command, args }: Pick<WorkerAgent, "command" | "args">): string =>
  [command, ...args].join(" ");

/** A model value with its source, `yes` or `no` for a flag, or `not set`. */
export function sourcedText(
  value: string | number | boolean | null | undefined,
  source: string | null,
): string {
  if (value === null || value === undefined) return NOT_SET;
  const text = typeof value === "boolean" ? (value ? "yes" : "no") : String(value);
  return source === null ? text : `${text} (${source})`;
}

export const effortsText = (efforts: readonly Effort[]): string =>
  efforts.length === 0 ? NOT_SET : efforts.join(", ");

const UNUSED_REASONS: Readonly<Record<UnusedReason, string>> = {
  "runtime-off": "runtime off",
  "check-failed": "check failed",
  "not-checked": "not checked",
  "not-offered": "no longer offered",
  disabled: "disabled",
  "no-tier": "no tier",
};

export function usageText(model: { used: boolean; reason: UnusedReason | null }): string {
  if (model.used) return "Used";
  return model.reason === null ? "Not used" : `Not used: ${UNUSED_REASONS[model.reason]}`;
}

const KEY_STATES: Readonly<Record<KeyState, string>> = {
  set: "Key set",
  "not-set": "Key not set",
  "not-needed": "No key needed",
};

export const keyStateText = (state: KeyState): string => KEY_STATES[state];

/** The values the tier and cache selects of a model form hold; `""` is the unset option. */
export function selectValuesOf({ tier, breaksCache }: Pick<ModelValues, "tier" | "breaksCache">): {
  tier: ModelTier | "";
  breaksCache: "" | "true" | "false";
} {
  return {
    tier: tier ?? "",
    breaksCache: breaksCache === null ? "" : breaksCache ? "true" : "false",
  };
}

/** `vanished` while `rows` is read and no longer holds it, else `null`. */
export function stillVanished<V extends { readonly id: string }>(
  vanished: V | null,
  rows: readonly { readonly id: string }[] | undefined,
): V | null {
  if (vanished === null || rows === undefined) return null;
  return rows.some((row) => row.id === vanished.id) ? null : vanished;
}
