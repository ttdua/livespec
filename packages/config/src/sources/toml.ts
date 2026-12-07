import { parse } from "@decimalturn/toml-patch";
import * as v from "valibot";
import { err, ok, type Result } from "@livespec/contracts";
import type { ConfigFileValues, Scalar, Section } from "../app-config.ts";
import type { ConfigIssue } from "../errors.ts";
import { FIELDS, fieldPath } from "../fields.ts";

const SOURCE = "config.toml";
const SECTIONS: readonly Section[] = ["server", "storage", "telemetry", "log"];

export type ParsedConfigToml = {
  /** The full parsed document, including unknown keys; used by the patcher. */
  raw: Record<string, unknown>;
  values: ConfigFileValues;
};

/** Extracts `(line, column)` from a toml-patch syntax error; the message itself quotes the source. */
export function syntaxPosition(message: string): string | undefined {
  const match = /^Error parsing TOML \((\d+), (\d+)\)/.exec(message);
  return match ? `line ${match[1]}, column ${match[2]}` : undefined;
}

function syntaxIssue(error: unknown): ConfigIssue {
  const position = syntaxPosition(error instanceof Error ? error.message : "");
  const message = position ? `${position}: invalid TOML` : "invalid TOML";
  return { source: SOURCE, path: "", message };
}

function isTable(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readSection(
  section: Section,
  table: Record<string, unknown>,
  issues: ConfigIssue[],
): Record<string, Scalar> {
  const out: Record<string, Scalar> = {};
  for (const field of FIELDS) {
    if (field.section !== section || field.fileKey === undefined) continue;
    const value = table[field.fileKey];
    if (value === undefined) continue;
    const checked = v.safeParse(field.schema, value);
    if (checked.success) out[field.fileKey] = checked.output as Scalar;
    else issues.push({ source: SOURCE, path: fieldPath(field), message: field.rule });
  }
  return out;
}

/** Parses and validates `config.toml`; unknown keys and sections are ignored. */
export function parseConfigToml(text: string): Result<ParsedConfigToml, ConfigIssue[]> {
  let raw: Record<string, unknown>;
  try {
    raw = parse(text) as Record<string, unknown>;
  } catch (error) {
    return err([syntaxIssue(error)]);
  }
  const values: ConfigFileValues = {};
  const issues: ConfigIssue[] = [];
  for (const section of SECTIONS) {
    const table = raw[section];
    if (table === undefined) continue;
    if (!isTable(table)) {
      issues.push({ source: SOURCE, path: section, message: "must be a table" });
      continue;
    }
    const read = readSection(section, table, issues);
    if (Object.keys(read).length > 0) values[section] = read;
  }
  return issues.length > 0 ? err(issues) : ok({ raw, values });
}
