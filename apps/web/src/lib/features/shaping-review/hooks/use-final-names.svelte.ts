import type { Brief } from "@livespec/shapings";
import type { ProposalEdit } from "@livespec/shapings/proposal";
import { untrack } from "svelte";
import { afterTimeout, type After } from "#lib/shared/domain/after-timeout.ts";
import { namesKey, seededNames } from "../domain/proposal-edits.ts";
import { previewNames } from "../remote/shaping-review.remote.ts";

export interface FinalNames {
  /** The final names of the wanted edits in brief order; `undefined` while they are not known. */
  readonly names: readonly string[] | undefined;
  /** The read of the names of these edits failed. */
  readonly failed: boolean;
  retry(): void;
}

/** Edits whose names are wanted; `seed` holds the names read with the content. */
export type WantedNames = Readonly<{
  requestId: string;
  brief: Brief;
  edits: readonly ProposalEdit[];
  seed: readonly string[];
}>;

type FinalNamesInput = Readonly<{
  /** `undefined` while there is nothing to name: closed, invalid or no proposed change. */
  wanted: () => WantedNames | undefined;
  refusals: () => number;
}>;

const DEBOUNCE_MS = 250;

class FinalNamesState implements FinalNames {
  readonly #input: FinalNamesInput;
  readonly #after: After;
  readonly #key: string | undefined;
  #answer = $state.raw<Readonly<{ key: string; names: readonly string[] }> | undefined>();
  #failedKey = $state<string | undefined>();
  /** Counts the reads, so that the answer of an outdated one is dropped. */
  #asked = 0;

  constructor(input: FinalNamesInput, after: After) {
    this.#input = input;
    this.#after = after;
    this.#key = $derived.by(() => {
      const wanted = input.wanted();
      return wanted === undefined ? undefined : namesKey(wanted.edits, input.refusals());
    });
    $effect(() => {
      const key = this.#key;
      return key === undefined ? undefined : untrack(() => this.#schedule(key));
    });
  }

  get names(): readonly string[] | undefined {
    const wanted = this.#input.wanted();
    if (wanted === undefined) return undefined;
    const answered = this.#answer?.key === this.#key ? this.#answer?.names : undefined;
    return answered ?? seededNames({ ...wanted, refusals: this.#input.refusals() });
  }

  get failed(): boolean {
    return this.#key !== undefined && this.#failedKey === this.#key;
  }

  retry = (): void => {
    if (this.#key !== undefined) void this.#ask(this.#key);
  };

  #schedule(key: string): (() => void) | undefined {
    if (this.names !== undefined) return undefined;
    const cancel = this.#after(DEBOUNCE_MS, () => void this.#ask(key));
    return () => {
      cancel();
      this.#asked += 1;
    };
  }

  async #ask(key: string): Promise<void> {
    const wanted = this.#input.wanted();
    if (wanted === undefined) return;
    const asked = ++this.#asked;
    this.#failedKey = undefined;
    const names = await read(wanted).catch(() => null);
    if (asked !== this.#asked) return;
    if (names === null) this.#failedKey = key;
    else this.#answer = { key, names };
  }
}

/** A fresh read, never a cached one: names are taken by others at any time. */
async function read({ requestId, edits }: WantedNames): Promise<readonly string[] | null> {
  const query = previewNames({ requestId, edits: edits.map(toArgument) });
  await query.refresh();
  return query.current ?? null;
}

const toArgument = ({ base, priority, dependsOn }: ProposalEdit) => ({
  base,
  priority,
  dependsOn: [...dependsOn],
});

/** The names the edited changes would get, read a moment after the last edit. */
export function useFinalNames(input: FinalNamesInput, after: After = afterTimeout): FinalNames {
  return new FinalNamesState(input, after);
}
