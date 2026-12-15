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
  get(name: string): AnyTool | undefined;
};

const NAME = /^[a-z][a-z0-9_]{0,63}$/;

function refuse(tool: string, reason: string): never {
  throw new ToolRegistrationError(tool, reason);
}

function validate(tool: AnyTool, existing: ReadonlyMap<string, unknown>): ObjectJsonSchema {
  const { name } = tool;
  if (!NAME.test(name)) refuse(name, "invalid name");
  if (existing.has(name)) refuse(name, "already registered");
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
  const tools = new Map<string, { tool: AnyTool; inputSchema: ObjectJsonSchema }>();
  return {
    register(tool) {
      const inputSchema = validate(tool, tools);
      tools.set(tool.name, { tool, inputSchema });
    },
    list(role) {
      return [...tools.values()]
        .filter((e) => e.tool.roles.includes(role))
        .map(({ tool, inputSchema }) => ({
          name: tool.name,
          description: tool.description,
          inputSchema,
        }))
        .toSorted((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    },
    get: (name) => tools.get(name)?.tool,
  };
}
