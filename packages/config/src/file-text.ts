import { patch } from "@decimalturn/toml-patch";
import { err, isRecord, ok, type Result } from "@livespec/contracts";
import { SECTIONS, type ConfigFileValues, type Scalar } from "./app-config.ts";
import type { ConfigIssue } from "./errors.ts";
import { FIELDS } from "./fields.ts";
import { parseConfigToml } from "./sources/toml.ts";

/** A patch as received: section names are not yet known to be valid. */
type PatchInput = Readonly<Record<string, Readonly<Record<string, Scalar | null>>>>;

const SOURCE = "config.toml";

/** Reads the known, validated values of a `config.toml` text. */
export function readConfigText(text: string): Result<ConfigFileValues, ConfigIssue[]> {
  const parsed = parseConfigToml(text);
  return parsed.ok ? ok(parsed.value.values) : err(parsed.error);
}

function unknownKeyIssues(patchValues: PatchInput): ConfigIssue[] {
  const issues: ConfigIssue[] = [];
  for (const [section, table] of Object.entries(patchValues)) {
    if (!(SECTIONS as readonly string[]).includes(section)) {
      issues.push({ source: SOURCE, path: section, message: "is not a known setting" });
      continue;
    }
    for (const key of Object.keys(table)) {
      const known = FIELDS.some((f) => f.section === section && f.fileKey === key);
      if (!known)
        issues.push({
          source: SOURCE,
          path: `${section}.${key}`,
          message: "is not a known setting",
        });
    }
  }
  return issues;
}

function applyPatch(
  raw: Readonly<Record<string, unknown>>,
  patchValues: PatchInput,
): Record<string, unknown> {
  const next: Record<string, unknown> = { ...raw };
  // Unknown sections were refused by `unknownKeyIssues`, so the known ones are all that remain.
  for (const section of SECTIONS) {
    const table = patchValues[section];
    if (table === undefined) continue;
    const existing = next[section];
    const copy: Record<string, unknown> = { ...(isRecord(existing) ? existing : {}) };
    for (const [key, value] of Object.entries(table)) {
      if (value === null) delete copy[key];
      else copy[key] = value;
    }
    next[section] = copy;
  }
  return next;
}

/** Wraps the TOML patch library; its error messages may echo values, so they are never surfaced. */
export function safePatch(
  text: string,
  next: Readonly<Record<string, unknown>>,
  patchFn: (text: string, next: Record<string, unknown>) => string = patch,
): Result<string, ConfigIssue[]> {
  try {
    return ok(patchFn(text, next));
  } catch {
    return err([{ source: SOURCE, path: "", message: "invalid TOML" }]);
  }
}

/**
 * Applies a patch to `config.toml` text, keeping comments and unknown keys.
 * The patched result is validated through the field table before it is returned.
 */
export function patchConfigText(
  text: string,
  patchValues: PatchInput,
): Result<string, ConfigIssue[]> {
  const parsed = parseConfigToml(text);
  if (!parsed.ok) return err(parsed.error);
  const unknown = unknownKeyIssues(patchValues);
  if (unknown.length > 0) return err(unknown);
  const patched = safePatch(text, applyPatch(parsed.value.raw, patchValues));
  if (!patched.ok) return err(patched.error);
  const output = patched.value;
  const checked = parseConfigToml(output);
  return checked.ok ? ok(output) : err(checked.error);
}
