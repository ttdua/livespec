import { MAX_TEXT } from "@livespec/orchestrator";
import { extractChips, formatChip, type Reference } from "@livespec/references";

/** The composer's saved state: the text holds chips in their stored syntax. */
export type ComposerDraft = {
  /** The message text with chips as `@[label](ref:kind/id@version)`. */
  readonly text: string;
  /** Idempotency key of the composed text; kept across retries, renewed when the text changes. */
  readonly key: string;
  /** The text the composer was filled with automatically; such a draft counts as empty. */
  readonly prefill?: string;
};

export type ComposerError = "empty" | "too-long";

export const COMPOSER_ERRORS: Readonly<Record<ComposerError | "not-saved", string>> = {
  empty: "The message is empty",
  "too-long": "The message is too long",
  "not-saved": "draft not saved",
};

export type TextEdit = { readonly text: string; readonly cursor: number };

/** Code points of the stored text, as the server counts them. */
export const storedLength = (text: string): number => Array.from(text).length;

/** The reason a text cannot be sent, `undefined` when it can. */
export function composerError(text: string): ComposerError | undefined {
  if (text.trim() === "") return "empty";
  return storedLength(text) > MAX_TEXT ? "too-long" : undefined;
}

/** A draft holding only its prefill (or nothing) is empty: it is not saved and the next opening replaces it. */
export function isEmptyDraft(draft: ComposerDraft): boolean {
  return draft.text.trim() === "" || draft.text === draft.prefill;
}

/** A chip followed by a space, marked as prefill. */
export function prefilledDraft(label: string, ref: Reference, key: string): ComposerDraft {
  const text = `${formatChip(label, ref)} `;
  return { text, key, prefill: text };
}

/** An edit renews the key and drops the prefill mark; the same text keeps the draft as it is. */
export function editedDraft(draft: ComposerDraft, text: string, freshKey: string): ComposerDraft {
  return text === draft.text ? draft : { text, key: freshKey };
}

/** Replaces `[start, end)` (the trigger text) with a chip and a space unless one follows; the cursor lands after them. */
export function insertChip(
  text: string,
  range: { readonly start: number; readonly end: number },
  label: string,
  ref: Reference,
): TextEdit {
  const rest = text.slice(range.end);
  const chip = /^\s/u.test(rest) ? formatChip(label, ref) : `${formatChip(label, ref)} `;
  const cursor = range.start + chip.length + (rest.startsWith(" ") ? 1 : 0);
  return {
    text: text.slice(0, range.start) + chip + rest,
    cursor,
  };
}

/** Removes the chip that ends exactly at `cursor` as a whole; `undefined` when none does. */
export function removeChipBefore(text: string, cursor: number): TextEdit | undefined {
  const chip = extractChips(text).find((c) => c.end === cursor);
  if (chip === undefined) return undefined;
  return { text: text.slice(0, chip.start) + text.slice(chip.end), cursor: chip.start };
}

/** A forge item as a chip: `#<n> <title>`, version 1 until forge items are indexed. */
export function forgeChipOf(item: {
  readonly number: number;
  readonly kind: "issue" | "pull-request";
  readonly title: string;
}): { label: string; ref: Reference } {
  return {
    label: `#${item.number} ${item.title}`,
    ref: { kind: item.kind, id: String(item.number), version: 1 },
  };
}

/** What an edit does to the stored draft: save it, clear a stored one the edit emptied, or nothing. */
export function draftAction(draft: ComposerDraft, hasStored: boolean): "save" | "clear" | "none" {
  if (!isEmptyDraft(draft)) return "save";
  return hasStored ? "clear" : "none";
}
