import type { ToolCallResult } from "./execute.ts";

/**
 * The text a model reads for a failed call: `failed: <code>: <message>`, followed by the details
 * as JSON on a second line when the handler gave any.
 */
export function failureText(r: Extract<ToolCallResult, { outcome: "failed" }>): string {
  const line = `failed: ${r.code}: ${r.message}`;
  return r.details === undefined ? line : `${line}\n${JSON.stringify(r.details)}`;
}
