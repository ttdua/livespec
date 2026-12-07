import type { AgentId } from "./ids.ts";

export type TokenUsage = {
  readonly input: number;
  readonly output: number;
  readonly cacheRead: number;
  readonly cacheWrite: number;
};

export const ZERO_USAGE: TokenUsage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };

export function addUsage(a: TokenUsage, b: TokenUsage): TokenUsage {
  return {
    input: a.input + b.input,
    output: a.output + b.output,
    cacheRead: a.cacheRead + b.cacheRead,
    cacheWrite: a.cacheWrite + b.cacheWrite,
  };
}

export type RepoRef = {
  readonly host: string;
  readonly owner: string;
  readonly name: string;
};

export type ModelRef = {
  readonly agentId: AgentId;
  readonly modelId: string;
};

export function sameModel(a: ModelRef, b: ModelRef): boolean {
  return a.agentId === b.agentId && a.modelId === b.modelId;
}
