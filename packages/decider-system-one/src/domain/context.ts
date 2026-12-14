import { MODE_TARGETS } from "@livespec/decider";
import { recordOrNull } from "./record-or-null.ts";

/** Target tier mix of a project mode (an entry of `MODE_TARGETS`). */
export type ModeTarget = (typeof MODE_TARGETS)[keyof typeof MODE_TARGETS];

export type DeciderContext = {
  readonly targetMix: ModeTarget;
  readonly riskSignals: readonly string[];
  readonly reviewerIndependence: boolean;
};

const MIX_KEYS = ["basic", "broad", "deep", "frontierCap"] as const;

const isFiniteNumber = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

const EMPTY_MIX: ModeTarget = { basic: 0, broad: 0, deep: 0, frontierCap: 0 };

function emptyContext(): DeciderContext {
  return { targetMix: { ...EMPTY_MIX }, riskSignals: [], reviewerIndependence: false };
}

export function encodeDeciderContext(context: DeciderContext): string {
  return JSON.stringify({
    targetMix: context.targetMix,
    riskSignals: context.riskSignals,
    reviewerIndependence: context.reviewerIndependence,
  });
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
  const top = recordOrNull(parsed);
  const mix = recordOrNull(top?.["targetMix"]);
  const signals = top?.["riskSignals"];
  if (mix === null || !Array.isArray(signals)) return emptyContext();
  const [basic, broad, deep, frontierCap] = MIX_KEYS.map((k) => mix[k]);
  if (
    !isFiniteNumber(basic) ||
    !isFiniteNumber(broad) ||
    !isFiniteNumber(deep) ||
    !isFiniteNumber(frontierCap)
  ) {
    return emptyContext();
  }
  const riskSignals = signals.filter((s): s is string => typeof s === "string");
  if (riskSignals.length !== signals.length) return emptyContext();
  return {
    targetMix: { basic, broad, deep, frontierCap },
    riskSignals,
    reviewerIndependence: top?.["reviewerIndependence"] === true,
  };
}
