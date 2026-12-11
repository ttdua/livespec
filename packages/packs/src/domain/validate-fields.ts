import type { IssueCollector } from "./issues.ts";

export type Obj = Readonly<Record<string, unknown>>;

export function isObj(v: unknown): v is Obj {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export const join = (base: string, key: string | number): string =>
  base === "" ? String(key) : `${base}.${key}`;

/** Reports `value` as an issue unless it is an object; returns it when it is. */
export function expectObject(c: IssueCollector, path: string, value: unknown): Obj | undefined {
  if (isObj(value)) return value;
  c.at(path, "must be an object");
  return undefined;
}

export function rejectUnknown(
  c: IssueCollector,
  path: string,
  obj: Obj,
  known: readonly string[],
): void {
  for (const key of Object.keys(obj)) {
    if (!known.includes(key)) c.at(join(path, key), "unknown field");
  }
}

export function nonEmptyString(
  c: IssueCollector,
  path: string,
  value: unknown,
): string | undefined {
  if (typeof value === "string" && value !== "") return value;
  c.at(path, "must be a non-empty string");
  return undefined;
}

export function stringList(c: IssueCollector, path: string, value: unknown): readonly string[] {
  if (!Array.isArray(value)) {
    c.at(path, "must be a list");
    return [];
  }
  const out: string[] = [];
  value.forEach((item, i) => {
    const s = nonEmptyString(c, join(path, i), item);
    if (s !== undefined) out.push(s);
  });
  return out;
}

export function countMap(
  c: IssueCollector,
  path: string,
  value: unknown,
): Readonly<Record<string, number>> {
  const obj = expectObject(c, path, value);
  const out: Record<string, number> = {};
  if (!obj) return out;
  for (const [key, n] of Object.entries(obj)) {
    if (typeof n === "number" && Number.isInteger(n) && n >= 0) out[key] = n;
    else c.at(join(path, key), "must be a non-negative integer");
  }
  return out;
}

export function stringMap(
  c: IssueCollector,
  path: string,
  value: unknown,
): Readonly<Record<string, string>> {
  const obj = expectObject(c, path, value);
  const out: Record<string, string> = {};
  if (!obj) return out;
  for (const [key, s] of Object.entries(obj)) {
    if (typeof s === "string") out[key] = s;
    else c.at(join(path, key), "must be a string");
  }
  return out;
}
