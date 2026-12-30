import * as v from "valibot";
import {
  capability,
  decisionFields,
  glossaryTerm,
  requirementFields,
  scenario,
  textDoc,
} from "../decode/decode.ts";
import type { DocKind, WriteContent } from "../domain/records.ts";

/**
 * Schema of the written content of each kind, as callers send it. Unlike the decoding of a delta
 * write, it refuses a key it does not know, at any depth.
 */
export const writtenContentSchemas: { [K in DocKind]: v.GenericSchema<unknown, WriteContent<K>> } =
  {
    capability: v.strictObject(capability.entries),
    requirement: v.strictObject({
      ...requirementFields,
      scenarios: v.array(v.strictObject(scenario.entries)),
    }),
    product: v.strictObject(textDoc.entries),
    constraints: v.strictObject(textDoc.entries),
    "glossary-term": v.strictObject(glossaryTerm.entries),
    decision: v.strictObject(decisionFields),
  };
