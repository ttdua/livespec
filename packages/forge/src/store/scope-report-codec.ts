import * as v from "valibot";
import type { ScopeReport } from "../domain/scope-report.ts";
import { GITEA_SCOPES } from "../domain/scopes.ts";
import { parseJson } from "../parse-json.ts";

/** Stored form of a scope report (`forge_connections.scope_report`). */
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

/** Reads a stored scope report; `undefined` for corrupt JSON or any shape that is not a `ScopeReport`. */
export function decodeReport(json: string): ScopeReport | undefined {
  const parsed = parseJson(json);
  if (!parsed.ok) return undefined;
  const report = v.safeParse(ScopeReportSchema, parsed.value);
  return report.success ? report.output : undefined;
}
