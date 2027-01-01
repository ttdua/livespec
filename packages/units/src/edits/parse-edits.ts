import {
  BUILD_MODES,
  CAPABILITY_TAGS,
  DIFFICULTIES,
  domainError,
  err,
  ok,
  type DomainError,
  type Result,
} from "@livespec/contracts";
import * as v from "valibot";
import type { ClassificationEdit } from "../domain/edits.ts";
import type { ContractIssue } from "../domain/unit.ts";

const edit = v.strictObject({
  unit: v.string("unit must be a unit id"),
  difficulty: v.picklist(DIFFICULTIES, "difficulty must be low, medium or high"),
  tags: v.array(v.picklist(CAPABILITY_TAGS, "unknown capability tag"), "tags must be a list"),
  buildMode: v.picklist(BUILD_MODES, "build mode must be inline or subagent"),
});

const edits = v.array(edit, "edits are a list");

const refusal = (issues: readonly ContractIssue[]): Result<never, DomainError<"invalid-edits">> =>
  err(domainError("invalid-edits", "the edits of the plan are invalid", { issues }));

const duplicates = (list: readonly ClassificationEdit[]): readonly ContractIssue[] =>
  list.flatMap(({ unit }, i) =>
    list.findIndex((other) => other.unit === unit) === i
      ? []
      : [{ path: `${i}.unit`, message: `unit "${unit}" is edited twice` }],
  );

const repeatedTags = (list: readonly ClassificationEdit[]): readonly ContractIssue[] =>
  list.flatMap(({ tags }, i) =>
    tags.flatMap((tag, j) =>
      tags.indexOf(tag) === j
        ? []
        : [{ path: `${i}.tags.${j}`, message: `tag "${tag}" is given twice` }],
    ),
  );

/**
 * Reads the edits of a plan as sent by a client; `undefined` is no edit. Refuses with every
 * invalid path in `details.issues`: a missing or unknown field, an unknown value, a repeated tag,
 * or a second edit of one unit.
 */
export function parseEdits(
  raw: unknown,
): Result<readonly ClassificationEdit[], DomainError<"invalid-edits">> {
  if (raw === undefined) return ok([]);
  const parsed = v.safeParse(edits, raw);
  if (!parsed.success) {
    return refusal(
      parsed.issues.map((i) => ({
        path: (i.path ?? []).map((item) => String(item.key)).join("."),
        message: i.message,
      })),
    );
  }
  const repeated = [...duplicates(parsed.output), ...repeatedTags(parsed.output)];
  return repeated.length > 0 ? refusal(repeated) : ok(parsed.output);
}
