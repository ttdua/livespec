import * as v from "valibot";
import { WHOLE_NUMBER_MESSAGE } from "../domain/worker-pool.ts";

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
