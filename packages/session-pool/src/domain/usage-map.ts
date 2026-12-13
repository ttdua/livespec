import type { TokenUsage } from "@livespec/contracts";

type Source = "pi-meta" | "usage";

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

const count = (v: unknown): number =>
  typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0;

function pick(resp: unknown, source: Source): Record<string, unknown> | undefined {
  if (!isRecord(resp)) return undefined;
  if (source === "usage") return isRecord(resp.usage) ? resp.usage : undefined;
  const meta = resp._meta;
  const pi = isRecord(meta) ? meta.piAcp : undefined;
  return isRecord(pi) && isRecord(pi.usage) ? pi.usage : undefined;
}

/** Reads a prompt response's token usage; missing fields count as 0. */
export function usageOf(source: Source, resp: unknown): TokenUsage {
  const u = pick(resp, source);
  return {
    input: count(u?.inputTokens),
    output: count(u?.outputTokens),
    cacheRead: count(u?.cachedReadTokens),
    cacheWrite: count(u?.cachedWriteTokens),
  };
}
