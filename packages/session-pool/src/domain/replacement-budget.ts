/** What the replacement rule reads of one stored session. */
export type PastSession = {
  /** 2 or higher for a replacement; `null` for a session without generations. */
  readonly generation: number | null;
  readonly createdAt: Date;
  /** `null` when no end is stored; the delay then counts from `createdAt`. */
  readonly endedAt: Date | null;
};

/** Whether the next session may be opened: at once, after `ms` milliseconds, or not at all. */
export type ReplacementPlan =
  | { readonly kind: "open" }
  | { readonly kind: "wait"; readonly ms: number }
  | { readonly kind: "spent"; readonly count: number; readonly windowMs: number };

type ReplacementLimit = { readonly count: number; readonly windowMs: number };

/** At most `count` replacements opened within `windowMs`; checked in order. */
export const REPLACEMENT_LIMITS: readonly [ReplacementLimit, ReplacementLimit] = [
  { count: 5, windowMs: 1_800_000 },
  { count: 20, windowMs: 86_400_000 },
];

/** The delay in ms after a session ended, by the replacements in the first limit's window. */
export const REPLACEMENT_DELAYS_MS: readonly [number, number, number] = [10_000, 30_000, 90_000];

/**
 * Plans the replacement of the latest of `past`, the sessions of one subject in creation order,
 * at the instant `now`. A reached limit answers `spent` with the replacements in its window.
 * Without a past session the answer is `open`.
 */
export function planReplacement(past: readonly PastSession[], now: Date): ReplacementPlan {
  const latest = past.at(-1);
  if (latest === undefined) return { kind: "open" };

  const replacements = past.filter((p) => p.generation !== null && p.generation >= 2);
  const within = (windowMs: number): number =>
    replacements.filter((p) => now.getTime() - p.createdAt.getTime() < windowMs).length;

  for (const limit of REPLACEMENT_LIMITS) {
    const count = within(limit.windowMs);
    if (count >= limit.count) return { kind: "spent", count, windowMs: limit.windowMs };
  }

  const [first, second, later] = REPLACEMENT_DELAYS_MS;
  const delay = [first, second][within(REPLACEMENT_LIMITS[0].windowMs)] ?? later;
  const since = latest.endedAt ?? latest.createdAt;
  const left = Math.min(delay, since.getTime() + delay - now.getTime());
  return left > 0 ? { kind: "wait", ms: left } : { kind: "open" };
}
