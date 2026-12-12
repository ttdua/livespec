import type { ToolCallResult } from "../services/execute.ts";

export type McpCallResult = {
  content: { type: "text"; text: string }[];
  structuredContent?: Record<string, unknown>;
  isError?: true;
};

const text = (value: string): { type: "text"; text: string }[] => [{ type: "text", text: value }];

const failure = (value: string): McpCallResult => ({ content: text(value), isError: true });

const isRecord = (data: unknown): data is Record<string, unknown> =>
  typeof data === "object" && data !== null && !Array.isArray(data);

// lib.d.ts types JSON.stringify as string, but it returns undefined for undefined/functions.
const jsonText = (data: unknown): string => {
  const encoded: unknown = JSON.stringify(data);
  return typeof encoded === "string" ? encoded : "null";
};

/** Maps a dispatcher result to an MCP `tools/call` result (design D7). */
export function toCallToolResult(result: ToolCallResult): McpCallResult {
  if (result.outcome === "ok") {
    const content = text(jsonText(result.data));
    return isRecord(result.data) ? { content, structuredContent: result.data } : { content };
  }
  if (result.outcome === "invalid") {
    return failure(
      `invalid: ${result.issues.map((i) => (i.path === "" ? i.message : `${i.path}: ${i.message}`)).join("; ")}`,
    );
  }
  if (result.outcome === "failed") {
    return failure(`failed: ${result.code}: ${result.message}`);
  }
  return failure(`${result.outcome}: ${result.message}`);
}
