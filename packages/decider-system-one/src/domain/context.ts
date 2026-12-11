import { MODE_TARGETS } from "@livespec/decider";

/** Target tier mix of a project mode (an entry of `MODE_TARGETS`). */
export type ModeTarget = (typeof MODE_TARGETS)[keyof typeof MODE_TARGETS];

export type DeciderContext = {
  readonly targetMix: ModeTarget;
  readonly riskSignals: readonly string[];
};

const MIX_KEYS = ["basic", "broad", "deep", "frontierCap"] as const;

const EMPTY_MIX: ModeTarget = { basic: 0, broad: 0, deep: 0, frontierCap: 0 };

function emptyContext(): DeciderContext {
  return { targetMix: { ...EMPTY_MIX }, riskSignals: [] };
}

export function encodeDeciderContext(context: DeciderContext): string {
  return JSON.stringify({ targetMix: context.targetMix, riskSignals: context.riskSignals });
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/** Never throws: a missing or malformed value gives an empty context. */
export function decodeDeciderContext(raw: string | undefined): DeciderContext {
  if (raw === undefined) return emptyContext();
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return emptyContext();
  }
  const top = asRecord(parsed);
  const mix = asRecord(top?.["targetMix"]);
  const signals = top?.["riskSignals"];
  if (mix === null || !Array.isArray(signals)) return emptyContext();
  if (!signals.every((s) => typeof s === "string")) return emptyContext();
  const numbers = MIX_KEYS.map((k) => mix[k]);
  if (!numbers.every((n) => typeof n === "number" && Number.isFinite(n))) return emptyContext();
  const [basic, broad, deep, frontierCap] = numbers as [number, number, number, number];
  return {
    targetMix: { basic, broad, deep, frontierCap },
    riskSignals: signals as string[],
  };
}
