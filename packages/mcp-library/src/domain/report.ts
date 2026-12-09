import { isValidToolName } from "./tool-name.ts";
import type { RuntimeReport } from "./values.ts";

/**
 * Drops server and tool names a denial could never hold, so a planned
 * allowlist never carries a comma, wildcard or +/- prefix.
 * `dropped` lists each removed name in report order (servers, their tools, then loose tools).
 */
export function sanitizeReport(r: RuntimeReport): {
  report: RuntimeReport;
  dropped: readonly string[];
} {
  const dropped: string[] = [];
  const keep = (name: string): boolean => {
    const valid = isValidToolName(name);
    if (!valid) dropped.push(name);
    return valid;
  };
  const servers = r.servers
    .filter((s) => keep(s.name))
    .map((s) => ({ name: s.name, tools: s.tools.filter(keep) }));
  return { report: { servers, tools: r.tools.filter(keep) }, dropped };
}
