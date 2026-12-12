import * as v from "valibot";
import type { Connection } from "./account.ts";
import { parseJson } from "../rest/json.ts";
import type { ScopeFix } from "./fixes.ts";
import { GITEA_SCOPES } from "./scopes.ts";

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

const ScopeFixSchema = v.variant("kind", [
  v.object({ kind: v.literal("command"), command: v.string() }),
  v.object({
    kind: v.literal("new-token"),
    settingsUrl: v.string(),
    scopes: v.array(v.picklist(GITEA_SCOPES)),
    commands: v.array(v.string()),
  }),
]);

const ScopeReportSchema: v.GenericSchema<unknown, ScopeReport> = v.variant("status", [
  v.object({ status: v.literal("ok") }),
  v.object({ status: v.literal("missing"), missing: v.array(v.string()), fix: ScopeFixSchema }),
  v.object({ status: v.literal("unknown"), reason: v.string() }),
]);

/** `undefined` for corrupt JSON or any shape that is not a `ScopeReport`. */
export function decodeReport(json: string): ScopeReport | undefined {
  const parsed = parseJson(json);
  if (!parsed.ok) return undefined;
  const report = v.safeParse(ScopeReportSchema, parsed.value);
  return report.success ? report.output : undefined;
}
