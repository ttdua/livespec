import { kindOf, type ReferenceKind } from "./kinds.ts";

export type SearchQuery = Readonly<{
  kind?: ReferenceKind;
  term: string;
  words: readonly string[];
}>;

const PREFIXED = /^\s*([^\s:]+):(.*)$/s;

export function splitWords(text: string): string[] {
  return text.split(/[^\p{L}\p{N}]+/u).filter((w) => w !== "");
}

export function parseQuery(raw: string): SearchQuery {
  const m = PREFIXED.exec(raw);
  const kind = m === null ? undefined : kindOf(m[1] as string);
  const rest = kind === undefined ? raw : (m?.[2] as string);
  const term = rest.trim().toLowerCase();
  const words = splitWords(term);
  return kind === undefined ? { term, words } : { kind, term, words };
}
