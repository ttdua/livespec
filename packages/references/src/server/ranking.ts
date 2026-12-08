import { fuzzyTitleMatch } from "../domain/fuzzy.ts";
import type { SearchQuery } from "../domain/query.ts";
import { splitWords } from "../domain/words.ts";

export type Tier = 1 | 2 | 3;

export type Ranked = Readonly<{ tier: Tier; open: boolean; updatedAt: number; title: string }>;

export const DEFAULT_LIMIT = 20;
export const MAX_LIMIT = 50;
const SHORT_TERM = 3;

export function clampLimit(limit?: number): number {
  return Math.min(MAX_LIMIT, Math.max(1, limit ?? DEFAULT_LIMIT));
}

/** Title tier: 1 title contains the term, 2 fuzzy title match (or word prefix for short terms). */
export function classifyTitle(query: SearchQuery, title: string, path: string): 1 | 2 | undefined {
  if (containsTerm(query.term, title)) return 1;
  if (fuzzyTitleMatch(query.words, title)) return 2;
  if (query.term.length < SHORT_TERM && hasWordPrefix(query.term, title, path)) return 2;
  return undefined;
}

/** Substring containment applies to the empty term and to terms of at least three characters. */
function containsTerm(term: string, title: string): boolean {
  return (term === "" || term.length >= SHORT_TERM) && title.toLowerCase().includes(term);
}

function hasWordPrefix(term: string, title: string, path: string): boolean {
  return splitWords(`${title.toLowerCase()} ${path.toLowerCase()}`).some((w) => w.startsWith(term));
}

/** Best (lowest) tier of the title match and the full-text match. */
export function bestTier(titleTier: 1 | 2 | undefined, inText: boolean): Tier | undefined {
  return titleTier ?? (inText ? 3 : undefined);
}

export function compareResults(a: Ranked, b: Ranked): number {
  if (a.tier !== b.tier) return a.tier - b.tier;
  if (a.open !== b.open) return a.open ? -1 : 1;
  if (a.updatedAt !== b.updatedAt) return b.updatedAt - a.updatedAt;
  return a.title < b.title ? -1 : a.title > b.title ? 1 : 0;
}
