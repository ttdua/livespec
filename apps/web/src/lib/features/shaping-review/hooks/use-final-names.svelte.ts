import type { Brief } from "@livespec/shapings";
import type { ProposalEdit } from "@livespec/shapings/proposal";
import { untrack } from "svelte";
import { afterTimeout, type After } from "#lib/shared/domain/after-timeout.ts";
import {
  createNamePreview,
  namesIn,
  previewKey,
  type NameAnswer,
  type NamePreview,
} from "../domain/name-preview.ts";
import { seededNames } from "../domain/proposal-edits.ts";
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
  contentVersion: string;
  brief: Brief;
  edits: readonly ProposalEdit[];
  seed: readonly string[];
}>;

type FinalNamesInput = Readonly<{
  /** `undefined` while there is nothing to name: closed, invalid or no proposed change. */
  wanted: () => WantedNames | undefined;
  refusals: () => number;
}>;

class FinalNamesState implements FinalNames {
  readonly #input: FinalNamesInput;
  readonly #preview: NamePreview<WantedNames>;
  readonly #key: string | undefined;
  #answer = $state.raw<NameAnswer | undefined>();

  constructor(input: FinalNamesInput, after: After) {
    this.#input = input;
    this.#preview = createNamePreview({
      read,
      after,
      answered: (answer) => {
        this.#answer = answer;
      },
    });
    this.#key = $derived.by(() => {
      const wanted = input.wanted();
      return wanted === undefined ? undefined : previewKey(wanted, input.refusals());
    });
    $effect(() => {
      const key = this.#key;
      untrack(() => this.#want(key));
      return () => this.#preview.drop();
    });
  }

  get names(): readonly string[] | undefined {
    const wanted = this.#input.wanted();
    if (wanted === undefined) return undefined;
    const seeded = seededNames({ ...wanted, refusals: this.#input.refusals() });
    return namesIn(this.#answer, this.#key, seeded);
  }

  get failed(): boolean {
    return this.#answer?.key === this.#key && this.#answer?.names === null;
  }

  retry = (): void => {
    const wanted = this.#input.wanted();
    if (this.#key !== undefined && wanted !== undefined) this.#preview.retry(this.#key, wanted);
  };

  #want(key: string | undefined): void {
    const wanted = this.#input.wanted();
    if (key !== undefined && wanted !== undefined) {
      this.#preview.want(key, wanted, this.names !== undefined);
    }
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
