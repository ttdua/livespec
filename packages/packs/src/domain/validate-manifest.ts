import { err, type Result } from "@livespec/contracts";
import { IssueCollector } from "./issues.ts";
import {
  invalidManifest,
  type InvalidManifest,
  type PackManifest,
  type PackPhase,
} from "./manifest.ts";
import { countMap, expectObject, join, nonEmptyString, rejectUnknown } from "./validate-fields.ts";
import { validatePhase } from "./validate-phase.ts";

const MANIFEST_FIELDS = ["name", "phases", "loops", "limits"] as const;

function validatePhases(c: IssueCollector, value: unknown): readonly PackPhase[] {
  if (!Array.isArray(value) || value.length === 0) {
    c.at("phases", "must be a non-empty list");
    return [];
  }
  const seen = new Set<string>();
  return value.flatMap((raw, i) => validatePhase(c, join("phases", i), raw, seen) ?? []);
}

/** Validates the whole manifest, reporting every problem with a dotted field path. */
export function validateManifest(input: unknown): Result<PackManifest, InvalidManifest> {
  const c = new IssueCollector();
  const obj = expectObject(c, "", input);
  if (!obj) return err(invalidManifest(c.issues));
  rejectUnknown(c, "", obj, MANIFEST_FIELDS);
  const name = nonEmptyString(c, "name", obj.name) ?? "";
  const phases = validatePhases(c, obj.phases);
  const loops = countMap(c, "loops", obj.loops);
  const limits = countMap(c, "limits", obj.limits);
  return c.finish({ name, phases, loops, limits });
}
