import type { ParsedSkill, UpdateDiff } from "./values.ts";

export function diffUpdate(
  current: readonly { name: string; latestHash: string; orphaned: boolean }[],
  fetched: readonly ParsedSkill[],
): UpdateDiff {
  const before = new Map(current.map((c) => [c.name, c]));
  const names = new Set(fetched.map((f) => f.name));
  const added: string[] = [];
  const updated: string[] = [];
  const unchanged: string[] = [];
  const restored: string[] = [];
  for (const f of fetched) {
    const was = before.get(f.name);
    if (!was) added.push(f.name);
    else {
      if (was.orphaned) restored.push(f.name);
      if (was.latestHash !== f.contentHash) updated.push(f.name);
      else if (!was.orphaned) unchanged.push(f.name);
    }
  }
  const orphaned = current.filter((c) => !c.orphaned && !names.has(c.name)).map((c) => c.name);
  return { added, updated, unchanged, orphaned, restored };
}
