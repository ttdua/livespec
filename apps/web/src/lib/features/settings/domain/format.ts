import type { UpdateResult } from "@livespec/skills";
import type { DeniedFor, ServerTransport } from "@livespec/mcp-library";
import type { SettingView } from "@livespec/config";
import { ALREADY_UP_TO_DATE, ALLOWED, DSN_NOT_SET, DSN_SET } from "./copy.ts";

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
