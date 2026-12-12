export type Obj = Readonly<Record<string, unknown>>;

export const isObject = (v: unknown): v is Obj =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const CONTROL = /\p{Cc}/u;

export const nonEmpty = (v: unknown): v is string =>
  typeof v === "string" && v.length > 0 && !CONTROL.test(v) && v.trim() === v;

export const isPositiveInteger = (v: unknown): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= 1;

export const isNonNegativeNumber = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= 0;

export const isScore = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1;

export const isStringArray = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((x) => typeof x === "string");

/** Copy of `o` without the keys whose value is `undefined`, so optional fields stay absent. */
export function omitUndefined<T extends object>(o: T): T {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Object.fromEntries erases the key types; dropping entries keeps T's shape
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
}

/** Copy of `m` without the given keys. */
export function omit<T extends object>(m: T, keys: readonly (keyof T)[]): T {
  const drop: readonly string[] = keys.map(String);
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Object.fromEntries erases the key types; dropping entries keeps T's shape
  return Object.fromEntries(Object.entries(m).filter(([k]) => !drop.includes(k))) as T;
}
