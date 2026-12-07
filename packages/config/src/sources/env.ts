import { err, ok, type Result } from "@livespec/contracts";
import type { PartialSettings, Scalar } from "../app-config.ts";
import type { ConfigIssue } from "../errors.ts";
import { FIELDS, fieldPath } from "../fields.ts";

/** Reads the `LIVESPEC_*` settings; an empty value is unset, anything else is validated. */
export function readEnv(
  env: Readonly<Record<string, string | undefined>>,
): Result<PartialSettings, ConfigIssue[]> {
  const settings: PartialSettings = {};
  const issues: ConfigIssue[] = [];
  for (const field of FIELDS) {
    const raw = env[field.env];
    if (raw === undefined || raw === "") continue;
    const parsed = field.fromString(raw);
    if (!parsed.ok) {
      issues.push({ source: field.env, path: fieldPath(field), message: parsed.error });
      continue;
    }
    const section = (settings[field.section] ??= {});
    section[field.prop] = parsed.value as Scalar;
  }
  return issues.length > 0 ? err(issues) : ok(settings);
}
