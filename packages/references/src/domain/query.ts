import { kindOf, type ReferenceKind } from "./kinds.ts";
import { splitWords } from "./words.ts";

export type SearchQuery = Readonly<{
  kind?: ReferenceKind;
  term: string;
  words: readonly string[];
}>;

const PREFIXED = /^\s*([^\s:]+):(.*)$/s;

export function parseQuery(raw: string): SearchQuery {
  const m = PREFIXED.exec(raw);
  const prefix = m?.[1];
  const kind = prefix === undefined ? undefined : kindOf(prefix);
  const rest = kind === undefined ? raw : (m?.[2] ?? raw);
  const term = rest.trim().toLowerCase();
  const words = splitWords(term);
  return kind === undefined ? { term, words } : { kind, term, words };
}
