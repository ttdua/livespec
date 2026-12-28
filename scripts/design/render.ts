import { breakdownArg, readJson, rowsSchema } from "./schemas.ts";

const rows = await readJson(breakdownArg(), rowsSchema);
const deps = new Map(rows.map((r) => [r[1], r[3]]));
const wave = new Map<string, number>();
const w = (id: string): number => {
  const known = wave.get(id);
  if (known !== undefined) return known;
  const v = Math.max(-1, ...(deps.get(id) ?? []).map(w)) + 1;
  wave.set(id, v);
  return v;
};
for (const r of rows) w(r[1]);
const out: string[] = [];
out.push(`---
title: livespec workbench — change breakdown
summary: The modules split into ${rows.length} OpenSpec changes, one GitHub issue each, with dependencies and parallel waves.
---

Status: **draft for review**. Each row becomes one OpenSpec change
(\`openspec/changes/<id>\`, pi-superspec) and one GitHub issue on
\`ttdua/livespec\`, a sub-issue of its module's parent issue, with "blocked by"
links for its dependencies.

**How parallel work stays unblocked:** \`domain-contracts\` defines the shared
types, the ports (forge, git, verify, decider, agent session, usage, clock,
events) and in-memory fakes. Most changes depend only on it and on the store,
and build and test against the fakes, so they do not wait for the real
adapters. A dependency is listed only where a change needs another change's
real behavior.

## Waves

A change can start when every change it depends on is merged. Changes in the
same wave are independent of each other.
`);
const by = new Map<number, string[]>();
for (const [id, v] of wave) by.set(v, [...(by.get(v) ?? []), id]);
for (const [v, l] of [...by].toSorted((a, b) => a[0] - b[0]))
  out.push(`- **Wave ${v}** (${l.length}): ${l.map((x) => "`" + x + "`").join(", ")}`);
out.push(`\n## Changes\n`);
const mods = [...new Set(rows.map((r) => r[0]))];
for (const m of mods) {
  out.push(`### Module \`${m}\`\n\n| Change | Wave | Scope | Depends on |\n|---|---|---|---|`);
  for (const [mm, id, scope, d] of rows)
    if (mm === m)
      out.push(
        `| \`${id}\` | ${wave.get(id)} | ${scope} | ${d.length > 0 ? d.map((x) => "`" + x + "`").join(", ") : "—"} |`,
      );
  out.push("");
}
process.stdout.write(`${out.join("\n")}\n`);
