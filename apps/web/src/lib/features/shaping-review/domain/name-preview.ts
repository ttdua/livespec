import type { ProposalEdit } from "@livespec/shapings/proposal";
import { namesKey } from "./proposal-edits.ts";

const DEBOUNCE_MS = 250;

/** What a preview read gave for `key`; `names` is `null` when it failed. */
export type NameAnswer = Readonly<{ key: string; names: readonly string[] | null }>;

/** Changes exactly when a preview read earlier no longer says what the names are. */
export const previewKey = (
  wanted: Readonly<{
    contentVersion: string;
    seed: readonly string[];
    edits: readonly ProposalEdit[];
  }>,
  refusals: number,
): string => JSON.stringify([wanted.contentVersion, wanted.seed, namesKey(wanted.edits, refusals)]);

/** The names of `key`: those read for it, else `seeded`. */
export const namesIn = (
  answer: NameAnswer | undefined,
  key: string | undefined,
  seeded: readonly string[] | undefined,
): readonly string[] | undefined => (answer?.key === key ? answer?.names : undefined) ?? seeded;

export type NamePreviewDeps<W> = Readonly<{
  /** `null` or a rejection is a failed read. */
  read: (wanted: W) => Promise<readonly string[] | null>;
  /** Calls `f` once in `ms` and returns its cancel. */
  after: (ms: number, f: () => void) => () => void;
  /** The answer of the latest read; `undefined` while one runs. */
  answered: (answer: NameAnswer | undefined) => void;
}>;

export interface NamePreview<W> {
  /** Supersedes what was wanted before, and reads `wanted` a moment later unless it is `known`. */
  want(key: string, wanted: W, known: boolean): void;
  /** Reads `wanted` at once. */
  retry(key: string, wanted: W): void;
  /** Cancels the waiting read and ignores the running one. */
  drop(): void;
}

/** Reads the names of the latest wanted edits; a superseded read never answers. */
export function createNamePreview<W>(deps: NamePreviewDeps<W>): NamePreview<W> {
  const { read, after, answered } = deps;
  let cancel: (() => void) | undefined;
  let latest = 0;

  function drop(): void {
    cancel?.();
    cancel = undefined;
    latest += 1;
  }

  async function ask(key: string, wanted: W): Promise<void> {
    drop();
    const asked = latest;
    answered(undefined);
    const names = await read(wanted).catch(() => null);
    if (asked === latest) answered({ key, names });
  }

  return {
    want(key, wanted, known) {
      drop();
      if (!known) cancel = after(DEBOUNCE_MS, () => void ask(key, wanted));
    },
    retry(key, wanted) {
      void ask(key, wanted);
    },
    drop,
  };
}
