import * as v from "valibot";
import { NAMED_ISSUES_MAX } from "../named-issues.ts";

/** A string of 1 to `max` characters. */
export const text = (max: number) => v.pipe(v.string(), v.minLength(1), v.maxLength(max));

/** The id of a chat message. */
export const messageIdArg = text(100);

/** Distinct issue numbers a message names. */
export const issueList = v.pipe(
  v.array(v.pipe(v.number(), v.integer(), v.minValue(1))),
  v.maxLength(NAMED_ISSUES_MAX),
  v.check((issues) => new Set(issues).size === issues.length, "must not repeat an issue"),
);
