import { breakdownArg, readJson, rowsSchema } from "./schemas.ts";

const rows = await readJson(breakdownArg(), rowsSchema);
const ids = new Set(rows.map((r) => r[1]));
const deps = new Map(rows.map((r) => [r[1], r[3]]));
for (const [, id, , d] of rows)
  for (const x of d) if (!ids.has(x)) throw new Error(`${id} -> unknown ${x}`);
const wave = new Map<string, number>();
const w = (id: string, seen = new Set<string>()): number => {
  const known = wave.get(id);
  if (known !== undefined) return known;
  if (seen.has(id)) throw new Error("cycle " + id);
  seen.add(id);
  const v = Math.max(-1, ...(deps.get(id) ?? []).map((x) => w(x, seen))) + 1;
  wave.set(id, v);
  return v;
};
for (const r of rows) w(r[1]);
const by = new Map<number, string[]>();
for (const [id, v] of wave) by.set(v, [...(by.get(v) ?? []), id]);
for (const [v, l] of [...by].toSorted((a, b) => a[0] - b[0]))
  process.stdout.write(`wave ${v} (${l.length}): ${l.join(", ")}\n`);
process.stdout.write(`total ${rows.length}\n`);
