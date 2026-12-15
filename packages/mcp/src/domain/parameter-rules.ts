import { isOneOf, isRecord } from "@livespec/contracts";

export type JsonSchema = Readonly<Record<string, unknown>>;

export const DECISION_WORDS = [
  "answer",
  "answers",
  "approve",
  "approved",
  "approval",
  "outcome",
] as const;

export const SCOPE_KEYS = [
  "project",
  "projectid",
  "repo",
  "repository",
  "owner",
  "shapingid",
  "changeid",
  "sessionid",
  "role",
  "taskid",
] as const;

type Violation = { key: string; rule: "decision" | "scope" };

function classify(key: string): "decision" | "scope" | undefined {
  const words = key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[\s_-]+/);
  if (words.some((w) => isOneOf(DECISION_WORDS, w))) return "decision";
  const flat = key.toLowerCase().replace(/[_-]/g, "");
  if (isOneOf(SCOPE_KEYS, flat)) return "scope";
  return undefined;
}

const join = (path: string, key: string) => (path === "" ? key : `${path}.${key}`);

function visitMap(map: unknown, path: string): Violation | undefined {
  if (!isRecord(map)) return undefined;
  for (const [key, sub] of Object.entries(map)) {
    const rule = classify(key);
    if (rule) return { key: join(path, key), rule };
    const found = visit(sub, join(path, key));
    if (found) return found;
  }
  return undefined;
}

function visitList(list: unknown, path: string): Violation | undefined {
  if (!Array.isArray(list)) return undefined;
  for (const sub of list) {
    const found = visit(sub, path);
    if (found) return found;
  }
  return undefined;
}

function visit(schema: unknown, path: string): Violation | undefined {
  if (!isRecord(schema)) return undefined;
  const { properties, patternProperties, additionalProperties, items } = schema;
  const itemPath = `${path}[]`;
  return (
    visitMap(properties, path) ??
    visitMap(patternProperties, path) ??
    visit(additionalProperties, path) ??
    visit(Array.isArray(items) ? undefined : items, itemPath) ??
    visitList(items, itemPath) ??
    visitList(schema["anyOf"], path) ??
    visitList(schema["oneOf"], path) ??
    visitList(schema["allOf"], path) ??
    visit(schema["not"], path) ??
    visit(schema["if"], path) ??
    visit(schema["then"], path) ??
    visit(schema["else"], path)
  );
}

/** Finds the first decision or scope parameter anywhere in a JSON Schema. */
export function forbiddenParameter(schema: JsonSchema): Violation | undefined {
  const direct = visit(schema, "");
  if (direct) return direct;
  for (const defs of [schema["$defs"], schema["definitions"]]) {
    if (!isRecord(defs)) continue;
    for (const def of Object.values(defs)) {
      const found = visit(def, "");
      if (found) return found;
    }
  }
  return undefined;
}

const SUBSCHEMA_LISTS = ["anyOf", "oneOf", "allOf"] as const;

function lenientIn(map: unknown, path: string): string | undefined {
  if (!isRecord(map)) return undefined;
  for (const [key, sub] of Object.entries(map)) {
    const found = lenient(sub, join(path, key));
    if (found !== undefined) return found;
  }
  return undefined;
}

function lenientInList(list: unknown, path: string): string | undefined {
  if (!Array.isArray(list)) return undefined;
  for (const sub of list) {
    const found = lenient(sub, path);
    if (found !== undefined) return found;
  }
  return undefined;
}

// `prefixItems`, `patternProperties`, `not` and `if/then/else` are not walked: Valibot's JSON Schema output does not emit them.
function lenient(schema: unknown, path: string): string | undefined {
  if (!isRecord(schema)) return undefined;
  if (schema["type"] === "object" && schema["additionalProperties"] !== false) return path;
  const { properties, additionalProperties, items } = schema;
  const itemSchemas = Array.isArray(items) ? items : [items];
  return (
    lenientIn(properties, join(path, "properties")) ??
    lenient(additionalProperties, join(path, "additionalProperties")) ??
    lenientInList(itemSchemas, join(path, "items")) ??
    SUBSCHEMA_LISTS.map((k) => lenientInList(schema[k], path)).find((p) => p !== undefined)
  );
}

/** Path of the first object schema that accepts unknown keys, `""` for the top level. */
export function lenientObjectPath(schema: JsonSchema): string | undefined {
  return (
    lenient(schema, "") ??
    lenientIn(schema["$defs"], "$defs") ??
    lenientIn(schema["definitions"], "definitions")
  );
}
