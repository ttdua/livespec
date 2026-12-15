import {
  BUILD_MODES,
  CAPABILITY_TAGS,
  DIFFICULTIES,
  err,
  idOf,
  ok,
  parseId,
  type DocId,
  type Result,
} from "@livespec/contracts";
import * as v from "valibot";
import type { ContractIssue, PlannedUnit } from "../domain/unit.ts";

const docId = v.pipe(
  v.string("must be a requirement id"),
  v.check((s) => parseId("doc", s).ok, "must be a valid requirement id"),
  v.transform((s): DocId => idOf("doc", s)),
);

/** The unit contract fields, shared by plans and amendments. */
export const contractEntries = {
  covers: v.array(docId, "covers must be a list"),
  scenarios: v.array(v.object({ requirementId: docId, name: v.string("must be a string") })),
  files: v.array(v.string("must be a string"), "files must be a list"),
  depends: v.array(v.string("must be a string"), "depends must be a list"),
  verify: v.string("verify must be a string"),
};

export const difficulty = v.picklist(DIFFICULTIES, "difficulty must be low, medium or high");

const unit = v.object({
  name: v.string("name must be a string"),
  difficulty,
  ...contractEntries,
  tags: v.optional(v.array(v.picklist(CAPABILITY_TAGS, "unknown capability tag"))),
  buildMode: v.optional(v.picklist(BUILD_MODES, "build mode must be inline or subagent")),
});

const plan = v.array(unit, "a plan is a list of units");

type Parsed = v.InferOutput<typeof unit>;

/** Drops absent optionals so the result fits `exactOptionalPropertyTypes`. */
function toPlanned({ tags, buildMode, ...rest }: Parsed): PlannedUnit {
  return { ...rest, ...(tags ? { tags } : {}), ...(buildMode ? { buildMode } : {}) };
}

export const pathOf = (issue: v.BaseIssue<unknown>): string =>
  (issue.path ?? []).map((item) => String(item.key)).join(".");

/** Shape check of the raw plan; contract rules live in `checkContracts`. */
export function parsePlannedUnits(
  raw: unknown,
): Result<readonly PlannedUnit[], readonly ContractIssue[]> {
  const parsed = v.safeParse(plan, raw);
  if (!parsed.success) {
    return err(parsed.issues.map((i) => ({ path: pathOf(i), message: i.message })));
  }
  return ok(parsed.output.map(toPlanned));
}
