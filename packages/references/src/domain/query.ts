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
  const kind = m === null ? undefined : kindOf(m[1] as string);
  const rest = kind === undefined ? raw : (m?.[2] as string);
  const term = rest.trim().toLowerCase();
  const words = splitWords(term);
  return kind === undefined ? { term, words } : { kind, term, words };
}
