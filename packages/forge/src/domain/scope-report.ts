import type { Connection } from "./account.ts";
import type { ScopeFix } from "./fixes.ts";

export type ScopeReport =
  | { readonly status: "ok" }
  | { readonly status: "missing"; readonly missing: readonly string[]; readonly fix: ScopeFix }
  | { readonly status: "unknown"; readonly reason: string };

/** The last scope report of a connection and when it was taken. */
export type ConnectionScope = { readonly report: ScopeReport; readonly checkedAt: Date };

/** A connection with its last stored scope report, absent when never checked. */
export type ListedConnection = Connection & { readonly scope?: ConnectionScope };

export function encodeReport(report: ScopeReport): string {
  return JSON.stringify(report);
}

/** `undefined` for corrupt JSON or any shape that is not a `ScopeReport`. */
export function decodeReport(json: string): ScopeReport | undefined {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return undefined;
  }
  return isReport(value) ? value : undefined;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const isStrings = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((s) => typeof s === "string");

function isFix(v: unknown): v is ScopeFix {
  if (!isRecord(v)) return false;
  if (v["kind"] === "command") return typeof v["command"] === "string";
  return (
    v["kind"] === "new-token" &&
    typeof v["settingsUrl"] === "string" &&
    isStrings(v["scopes"]) &&
    isStrings(v["commands"])
  );
}

function isReport(v: unknown): v is ScopeReport {
  if (!isRecord(v)) return false;
  switch (v["status"]) {
    case "ok":
      return true;
    case "missing":
      return isStrings(v["missing"]) && isFix(v["fix"]);
    case "unknown":
      return typeof v["reason"] === "string";
    default:
      return false;
  }
}
