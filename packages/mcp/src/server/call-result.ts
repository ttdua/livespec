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

/** Maps a dispatcher result to an MCP `tools/call` result (design D7). */
export function toCallToolResult(result: ToolCallResult): McpCallResult {
  switch (result.outcome) {
    case "ok": {
      const content = text(JSON.stringify(result.data) ?? "null");
      return isRecord(result.data) ? { content, structuredContent: result.data } : { content };
    }
    case "invalid":
      return failure(
        `invalid: ${result.issues.map((i) => (i.path === "" ? i.message : `${i.path}: ${i.message}`)).join("; ")}`,
      );
    case "failed":
      return failure(`failed: ${result.code}: ${result.message}`);
    default:
      return failure(`${result.outcome}: ${result.message}`);
  }
}
