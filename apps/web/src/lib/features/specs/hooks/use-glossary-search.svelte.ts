import { filterTerms } from "../domain/glossary-filter.ts";
import type { TermRow } from "../domain/types.ts";

export interface GlossarySearch {
  text: string;
  readonly matches: readonly TermRow[];
}

class GlossarySearchState implements GlossarySearch {
  text = $state("");
  readonly matches: readonly TermRow[];

  constructor(rows: () => readonly TermRow[]) {
    this.matches = $derived(filterTerms(rows(), this.text));
  }
}

export function useGlossarySearch(rows: () => readonly TermRow[]): GlossarySearch {
  return new GlossarySearchState(rows);
}
