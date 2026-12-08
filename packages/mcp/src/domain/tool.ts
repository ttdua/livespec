import type { DomainError, Result, SessionRole } from "@livespec/contracts";
import type * as v from "valibot";
import type { SessionBinding } from "./binding.ts";

export type ToolArgs =
  | v.ObjectSchema<v.ObjectEntries, any>
  | v.StrictObjectSchema<v.ObjectEntries, any>
  | v.LooseObjectSchema<v.ObjectEntries, any>;

export type ToolContext = Readonly<{ binding: SessionBinding }>;

export type ToolError = DomainError<string>;

export interface Tool<A extends ToolArgs> {
  readonly name: string;
  readonly description: string;
  readonly roles: readonly SessionRole[];
  readonly args: A;
  check?(ctx: ToolContext, args: v.InferOutput<A>): Promise<Result<void, { message: string }>>;
  run(ctx: ToolContext, args: v.InferOutput<A>): Promise<Result<unknown, ToolError>>;
}

export type AnyTool = Tool<ToolArgs>;

export function defineTool<A extends ToolArgs>(tool: Tool<A>): Tool<A> {
  return tool;
}
