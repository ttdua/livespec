export const FILTERED = "[Filtered]";
const CIRCULAR = "[Circular]";

/** Keys whose whole value is replaced (matched against the full key, case-insensitive). */
const KEY_PATTERNS: readonly RegExp[] = [
  /^(cookie|set-cookie|authorization)$/i,
  /token|secret|password|api[-_]?key|private[-_]?key|dsn/i,
  /^(env|environ|prompts?|contents?|text|diff|patch|body|args|arguments)$/i,
];

/** String patterns; each match is replaced by the given replacement. */
const STRING_PATTERNS: readonly (readonly [RegExp, string])[] = [
  [/\bgh[pousr]_[A-Za-z0-9]{20,}/g, FILTERED],
  [/\bgithub_pat_[A-Za-z0-9_]{20,}/g, FILTERED],
  [/\b(?:token|bearer)\s+[^\s,;"']+/gi, FILTERED],
];

/** Fields removed from any object stored under the key `request`. */
const REQUEST_REMOVED: readonly string[] = ["cookies", "data", "env", "query_string"];

/** `text` with every known token format replaced by `FILTERED`. */
export function scrubText(text: string): string {
  let out = text;
  for (const [pattern, replacement] of STRING_PATTERNS) out = out.replace(pattern, replacement);
  return out;
}

const isFilteredKey = (key: string): boolean => KEY_PATTERNS.some((p) => p.test(key));

function walk(value: unknown, ancestors: Set<object>, filterKeys: boolean, key = ""): unknown {
  if (typeof value === "string") return scrubText(value);
  if (value === null || typeof value !== "object") return value;
  if (ancestors.has(value)) return CIRCULAR;
  ancestors.add(value);
  try {
    if (Array.isArray(value)) return value.map((item) => walk(item, ancestors, filterKeys));
    const out: Record<string, unknown> = {};
    for (const [field, child] of Object.entries(value)) {
      if (filterKeys && key === "request" && REQUEST_REMOVED.includes(field)) continue;
      out[field] =
        filterKeys && isFilteredKey(field) ? FILTERED : walk(child, ancestors, filterKeys, field);
    }
    return out;
  } finally {
    ancestors.delete(value);
  }
}

/** Deep copy of an event, transaction or breadcrumb with secrets and content removed. */
export function scrub(value: unknown): unknown {
  return walk(value, new Set(), true);
}

/**
 * Scrubs a log record: `attributes` like an event, the message by string patterns only (the
 * message is never key-filtered).
 */
export function scrubLog(log: unknown): unknown {
  if (log === null || typeof log !== "object" || Array.isArray(log)) return scrub(log);
  const out: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(log)) {
    if (key === "attributes") out[key] = scrub(child);
    else out[key] = walk(child, new Set(), false);
  }
  return out;
}
