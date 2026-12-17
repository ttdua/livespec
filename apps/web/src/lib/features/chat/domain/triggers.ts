import { extractChips } from "@livespec/references";

export type Trigger = {
  readonly char: "@" | "#";
  /** The typed text after the trigger character. */
  readonly query: string;
  /** Offset of the trigger character; the typed text spans `[start, end)`. */
  readonly start: number;
  readonly end: number;
};

/**
 * The `@` or `#` word the cursor is in, when it starts the word; `a@b` is not one, and neither is
 * text inside a chip. A typed `#12` stays text: only choosing a result makes a chip.
 */
export function detectTrigger(text: string, cursor: number): Trigger | undefined {
  if (extractChips(text).some((c) => cursor > c.start && cursor < c.end)) return undefined;
  let start = cursor;
  while (start > 0 && !/\s/u.test(text.charAt(start - 1))) start -= 1;
  const char = text.charAt(start);
  if (start >= cursor || (char !== "@" && char !== "#")) return undefined;
  return { char, query: text.slice(start + 1, cursor), start, end: cursor };
}
