import type { DomainError, Result, SessionRole } from "@livespec/contracts";
import type * as v from "valibot";

import type { SessionBinding } from "./binding.ts";

type Message<Issue extends v.BaseIssue<unknown>> = v.ErrorMessage<Issue> | undefined;

export type ToolArgs =
  | v.ObjectSchema<v.ObjectEntries, Message<v.ObjectIssue>>
  | v.StrictObjectSchema<v.ObjectEntries, Message<v.StrictObjectIssue>>
  | v.LooseObjectSchema<v.ObjectEntries, Message<v.LooseObjectIssue>>;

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
