import * as v from "valibot";
import type { SessionBinding } from "../domain/binding.ts";
import type { ToolRegistry } from "./registry.ts";

export type CallOutcome = "ok" | "invalid" | "refused" | "unavailable" | "failed" | "error";

export type ToolCallResult =
  | { outcome: "ok"; data: unknown }
  | { outcome: "invalid"; issues: readonly { path: string; message: string }[] }
  | { outcome: "refused"; message: string }
  | { outcome: "unavailable"; message: string }
  | {
      outcome: "failed";
      code: string;
      message: string;
      details?: Readonly<Record<string, unknown>>;
    }
  | { outcome: "error"; message: string };

export const unavailable = (name: string): ToolCallResult => ({
  outcome: "unavailable",
  message: `tool ${name} is not available in this session`,
});

/**
 * Pure pipeline: look up, validate, check, run, serialise. Handler and check
 * exceptions propagate; the caller turns them into `error`.
 * Valibot's parsed output is passed to the handler unchecked (AnyTool).
 */
export async function execute(
  registry: ToolRegistry,
  binding: SessionBinding,
  name: string,
  rawArgs: unknown,
): Promise<ToolCallResult> {
  const tool = registry.get(binding.role, name);
  if (tool === undefined) return unavailable(name);

  const parsed = v.safeParse(tool.args, rawArgs ?? {});
  if (!parsed.success) {
    return {
      outcome: "invalid",
      issues: parsed.issues.map((issue) => ({
        path: v.getDotPath(issue) ?? "",
        message: issue.message,
      })),
    };
  }

  const ctx = { binding };
  if (tool.check !== undefined) {
    const checked = await tool.check(ctx, parsed.output);
    if (!checked.ok) return { outcome: "refused", message: checked.error.message };
  }

  const ran = await tool.run(ctx, parsed.output);
  if (!ran.ok) {
    const { code, message, details } = ran.error;
    if (details === undefined) return { outcome: "failed", code, message };
    JSON.stringify(details);
    return { outcome: "failed", code, message, details };
  }
  JSON.stringify(ran.value);
  return { outcome: "ok", data: ran.value };
}
