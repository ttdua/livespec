import * as v from "valibot";
import { WHOLE_NUMBER_MESSAGE } from "../domain/worker-pool.ts";

/** The trimmed, non-empty lines of a text. */
export const lines = (text: string): string[] =>
  text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "");

/** A text area as its trimmed, non-empty lines. */
export const lineList = v.pipe(v.optional(v.string(), ""), v.transform(lines));

export const wholeNumber = v.pipe(
  v.number(WHOLE_NUMBER_MESSAGE),
  v.integer(WHOLE_NUMBER_MESSAGE),
  v.minValue(1, WHOLE_NUMBER_MESSAGE),
);

/** A button posts the state it switches to as text. */
export const switchTarget = v.pipe(
  v.picklist(["true", "false"]),
  v.transform((target) => target === "true"),
);

/** The settings version a form was shown with. */
export const shownVersion = v.pipe(v.number(), v.integer(), v.minValue(1));
