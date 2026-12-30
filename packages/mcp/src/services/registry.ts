import { isOneOf, SESSION_ROLES, type SessionRole } from "@livespec/contracts";
import { toJsonSchema } from "@valibot/to-json-schema";
import {
  forbiddenParameter,
  lenientObjectPath,
  type JsonSchema,
} from "../domain/parameter-rules.ts";
import type { AnyTool } from "../domain/tool.ts";

export class ToolRegistrationError extends Error {
  readonly tool: string;
  readonly reason: string;
  constructor(tool: string, reason: string) {
    super(`tool ${tool}: ${reason}`);
    this.name = "ToolRegistrationError";
    this.tool = tool;
    this.reason = reason;
  }
}

export type ObjectJsonSchema = JsonSchema & { readonly type: "object" };
export type ListedTool = Readonly<{
  name: string;
  description: string;
  inputSchema: ObjectJsonSchema;
}>;

export type ToolRegistry = {
  register(tool: AnyTool): void;
  list(role: SessionRole): readonly ListedTool[];
  get(role: SessionRole, name: string): AnyTool | undefined;
};

const NAME = /^[a-z][a-z0-9_]{0,63}$/;

function refuse(tool: string, reason: string): never {
  throw new ToolRegistrationError(tool, reason);
}

type Entry = Readonly<{ tool: AnyTool; inputSchema: ObjectJsonSchema }>;
type EntriesByRole = ReadonlyMap<SessionRole, ReadonlyMap<string, Entry>>;

function validate(tool: AnyTool, existing: EntriesByRole): ObjectJsonSchema {
  const { name } = tool;
  if (!NAME.test(name)) refuse(name, "invalid name");
  if (tool.roles.some((role) => existing.get(role)?.has(name) === true)) {
    refuse(name, "already registered");
  }
  if (tool.roles.length === 0) refuse(name, "no roles");
  for (const role of tool.roles) {
    if (!isOneOf(SESSION_ROLES, role)) refuse(name, `unknown role ${String(role)}`);
  }
  const { $schema: _omit, ...inputSchema } = toJsonSchema(tool.args, { errorMode: "ignore" });
  if (inputSchema["type"] !== "object") refuse(name, "args must be an object schema");
  const lenient = lenientObjectPath(inputSchema);
  if (lenient !== undefined) refuse(name, `args must refuse unknown keys at ${lenient}`);
  const bad = forbiddenParameter(inputSchema);
  if (bad) refuse(name, `${bad.rule} parameter ${bad.key}`);
  return { ...inputSchema, type: "object" };
}

export function createToolRegistry(): ToolRegistry {
  const byRole = new Map<SessionRole, Map<string, Entry>>();
  return {
    register(tool) {
      const inputSchema = validate(tool, byRole);
      for (const role of tool.roles) {
        const entries = byRole.get(role) ?? new Map<string, Entry>();
        entries.set(tool.name, { tool, inputSchema });
        byRole.set(role, entries);
      }
    },
    list(role) {
      return [...(byRole.get(role)?.values() ?? [])]
        .map(({ tool, inputSchema }) => ({
          name: tool.name,
          description: tool.description,
          inputSchema,
        }))
        .toSorted((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    },
    get: (role, name) => byRole.get(role)?.get(name)?.tool,
  };
}
