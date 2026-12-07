import { patch } from "@decimalturn/toml-patch";
import { err, ok, type Result } from "@livespec/contracts";
import type { ConfigFileValues, ConfigPatch, Section } from "./app-config.ts";
import type { ConfigIssue } from "./errors.ts";
import { FIELDS } from "./fields.ts";
import { parseConfigToml } from "./sources/toml.ts";

const SOURCE = "config.toml";
const SECTIONS: ReadonlySet<string> = new Set(FIELDS.map((f) => f.section));

/** Reads the known, validated values of a `config.toml` text. */
export function readConfigText(text: string): Result<ConfigFileValues, ConfigIssue[]> {
  const parsed = parseConfigToml(text);
  return parsed.ok ? ok(parsed.value.values) : err(parsed.error);
}

function unknownKeyIssues(patchValues: ConfigPatch): ConfigIssue[] {
  const issues: ConfigIssue[] = [];
  for (const [section, table] of Object.entries(patchValues)) {
    if (!SECTIONS.has(section)) {
      issues.push({ source: SOURCE, path: section, message: "is not a known setting" });
      continue;
    }
    for (const key of Object.keys(table ?? {})) {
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
  raw: Record<string, unknown>,
  patchValues: ConfigPatch,
): Record<string, unknown> {
  const next: Record<string, unknown> = { ...raw };
  for (const [section, table] of Object.entries(patchValues) as [
    Section,
    Record<string, unknown>,
  ][]) {
    const copy: Record<string, unknown> = {
      ...(next[section] as Record<string, unknown> | undefined),
    };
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
  next: Record<string, unknown>,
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
  patchValues: ConfigPatch,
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
