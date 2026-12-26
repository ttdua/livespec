/** The limits of a model, in tokens. A `contextWindow` of 0 means the model lists none. */
export type ModelLimits = Readonly<{ contextWindow: number; maxTokens: number }>;

/** The part of the context window each part of a request may take, in percent. */
export const SHARES = {
  questions: 5,
  conversation: 10,
  status: 10,
  notices: 5,
  input: 10,
  toolResult: 10,
  toolRound: 15,
  summary: 20,
  summaryUnrouted: 10,
} as const;

const FALLBACK_WINDOW = 32_000;
const ANSWER_MARGIN_PERCENT = 5;
const DENSE_TAIL_PERCENT = 25;
const MAX_RESERVE_PERCENT = 40;
const MAX_KEEP_PERCENT = 25;
const KEPT_BELOW_THRESHOLD_PERCENT = 45;
const BACKGROUND_START_PERCENT = 50;

const ASCII_CHARS_PER_TOKEN = 3.5;
const UNITS_PER_TOKEN = 7;
const ASCII_UNITS = 2;
const LAST_ASCII_CODE = 0x7f;

const windowOf = (limits: ModelLimits): number => limits.contextWindow || FALLBACK_WINDOW;

const percentOf = (window: number, percent: number): number => (window * percent) / 100;

/** Tokens `part` may take on this model, rounded down. */
export function shareOf(limits: ModelLimits, part: keyof typeof SHARES): number {
  return Math.floor(percentOf(windowOf(limits), SHARES[part]));
}

/** Size of the UTF-16 unit at `index` in sevenths of a token, so sums stay exact integers. */
const unitsAt = (text: string, index: number): number =>
  text.charCodeAt(index) <= LAST_ASCII_CODE ? ASCII_UNITS : UNITS_PER_TOKEN;

function unitsOf(text: string): number {
  let units = 0;
  for (let i = 0; i < text.length; i++) units += unitsAt(text, i);
  return units;
}

/** One token per 3.5 ASCII characters and one per other UTF-16 unit, rounded up. */
export function estimateTokens(text: string): number {
  return Math.ceil(unitsOf(text) / UNITS_PER_TOKEN);
}

const isPairAt = (text: string, index: number): boolean => (text.codePointAt(index) ?? 0) > 0xffff;

/** Length of the longest start of `text` within `units` that does not split a surrogate pair. */
function startLength(text: string, units: number): number {
  let length = 0;
  let used = 0;
  while (length < text.length) {
    const width = isPairAt(text, length) ? 2 : 1;
    used += unitsAt(text, length) * width;
    if (used > units) break;
    length += width;
  }
  return length;
}

/** Length of the longest end of `text` within `units` that does not split a surrogate pair. */
function endLength(text: string, units: number): number {
  let length = 0;
  let used = 0;
  while (length < text.length) {
    const last = text.length - length - 1;
    const width = last > 0 && isPairAt(text, last - 1) ? 2 : 1;
    used += unitsAt(text, last) * width;
    if (used > units) break;
    length += width;
  }
  return length;
}

const leftOutMarker = (characters: number): string => `\n[… ${characters} characters left out …]\n`;

/**
 * `text` within `maxTokens`: unchanged when it fits, else its start (two thirds of the room), a
 * line with the number of UTF-16 units left out, and its end. Empty when not even that line fits.
 */
export function shorten(text: string, maxTokens: number): string {
  const maxUnits = maxTokens * UNITS_PER_TOKEN;
  if (unitsOf(text) <= maxUnits) return text;
  const room = maxUnits - unitsOf(leftOutMarker(text.length));
  if (room < 0) return "";
  const start = text.slice(0, startLength(text, Math.floor((room * 2) / 3)));
  const rest = text.slice(start.length);
  const end = rest.slice(rest.length - endLength(rest, room - unitsOf(start)));
  return `${start}${leftOutMarker(rest.length - end.length)}${end}`;
}

/** The most tokens each text may take so that all of them fit `maxTokens`; no limit when they do. */
function evenLimit(sizes: readonly number[], maxTokens: number): number {
  let left = maxTokens;
  const ascending = sizes.toSorted((a, b) => a - b);
  for (const [i, size] of ascending.entries()) {
    const limit = Math.floor(left / (ascending.length - i));
    if (size > limit) return limit;
    left -= size;
  }
  return Infinity;
}

/**
 * `texts` within `maxTokens` together. The ones below an even share stay whole, and the others share
 * what is left evenly, each shortened with the number of characters left out.
 */
export function shortenEvenly(texts: readonly string[], maxTokens: number): readonly string[] {
  const limit = evenLimit(texts.map(estimateTokens), maxTokens);
  return limit === Infinity ? texts : texts.map((text) => shorten(text, limit));
}

/** How many times more tokens per character the densest part has than ASCII text; at least 1. */
export function densityOf(parts: readonly string[]): number {
  return parts.reduce(
    (highest, part) =>
      part === ""
        ? highest
        : Math.max(highest, estimateTokens(part) / Math.ceil(part.length / ASCII_CHARS_PER_TOKEN)),
    1,
  );
}

/**
 * The compaction settings of a conversation on this model, in tokens: the room for the answer, the
 * recent context a compaction keeps, and the distance below the blocking threshold at which a
 * background compaction starts. `density` is that of the texts of the wake, as `densityOf` gives it.
 */
export function compactionFor(
  limits: ModelLimits,
  density: number,
): { reserveTokens: number; keepRecentTokens: number; backgroundTokens: number } {
  const window = windowOf(limits);
  const reserveTokens = Math.floor(
    Math.min(
      limits.maxTokens +
        percentOf(window, ANSWER_MARGIN_PERCENT) +
        percentOf(window, DENSE_TAIL_PERCENT) * (1 - 1 / density),
      percentOf(window, MAX_RESERVE_PERCENT),
    ),
  );
  const threshold = window - reserveTokens;
  const kept = Math.min(
    percentOf(window, MAX_KEEP_PERCENT),
    threshold - percentOf(window, KEPT_BELOW_THRESHOLD_PERCENT),
  );
  return {
    reserveTokens,
    keepRecentTokens: Math.floor(kept / density),
    backgroundTokens: threshold - Math.floor(percentOf(window, BACKGROUND_START_PERCENT)),
  };
}
