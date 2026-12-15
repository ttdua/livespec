import { MODE_TARGETS } from "@livespec/decider";
import { recordOrNull } from "./record-or-null.ts";
import { EFFORT_TRIGGER_KINDS, type EffortTriggerKind } from "./triggers.ts";

/** Target tier mix of a project mode (an entry of `MODE_TARGETS`). */
export type ModeTarget = (typeof MODE_TARGETS)[keyof typeof MODE_TARGETS];

/** A trigger as the decider sees it: kind and text, never the id. */
export type ContextTrigger = { readonly kind: EffortTriggerKind; readonly text: string };

export type DeciderContext = {
  readonly targetMix: ModeTarget;
  readonly riskSignals: readonly string[];
  readonly reviewerIndependence: boolean;
  readonly triggers: readonly ContextTrigger[];
};

export const TRIGGER_TEXT_MAX_CHARS = 2000;
export const BATCH_CONTEXT_MAX_TRIGGERS = 20;

const MIX_KEYS = ["basic", "broad", "deep", "frontierCap"] as const;

const isFiniteNumber = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

const EMPTY_MIX: ModeTarget = { basic: 0, broad: 0, deep: 0, frontierCap: 0 };

function emptyContext(): DeciderContext {
  return {
    targetMix: { ...EMPTY_MIX },
    riskSignals: [],
    reviewerIndependence: false,
    triggers: [],
  };
}

/** The latest triggers, each text cut to the max chars. */
function boundTriggers(triggers: readonly ContextTrigger[]): ContextTrigger[] {
  return triggers
    .slice(-BATCH_CONTEXT_MAX_TRIGGERS)
    .map((t) => ({ kind: t.kind, text: t.text.slice(0, TRIGGER_TEXT_MAX_CHARS) }));
}

const isKind = (k: unknown): k is EffortTriggerKind =>
  EFFORT_TRIGGER_KINDS.some((kind) => kind === k);

/** Parses the wire `triggers`; any malformed entry gives none. */
function decodeTriggers(raw: unknown): ContextTrigger[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) return [];
  const out: ContextTrigger[] = [];
  for (const item of raw) {
    const t = recordOrNull(item);
    if (t === null || !isKind(t["kind"]) || typeof t["text"] !== "string") return [];
    out.push({ kind: t["kind"], text: t["text"] });
  }
  return boundTriggers(out);
}

export function encodeDeciderContext(context: DeciderContext): string {
  return JSON.stringify({
    targetMix: context.targetMix,
    riskSignals: context.riskSignals,
    reviewerIndependence: context.reviewerIndependence,
    triggers: boundTriggers(context.triggers),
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
    triggers: decodeTriggers(top?.["triggers"]),
  };
}
