import {
  idOf,
  type ChangeId,
  type Clock,
  type DomainEvent,
  type ModelTier,
  type PhaseKind,
  type ProjectId,
  type UsagePort,
  type UsageRecord,
} from "@livespec/contracts";
import type { UsagePrices, UsageSettingsService } from "@livespec/usage";
import type { CostTarget } from "./fixture-source.ts";

export interface UsageSeedPorts {
  addProject(name: string): Promise<ProjectId>;
  createChange(projectId: ProjectId, key: string, base: string): Promise<ChangeId>;
  usage: UsagePort;
  prices: UsagePrices;
  settings: UsageSettingsService;
  emit(events: readonly DomainEvent[]): Promise<void>;
  clearUsage(projectIds: readonly ProjectId[]): Promise<void>;
  clock: Clock;
}

export interface SeededUsage {
  projects: { id: string; name: string }[];
  changes: { id: string; name: string; projectId: string }[];
}

export const FIXTURE_RETENTION_DAYS = 92;
const DAY_MS = 24 * 60 * 60 * 1000;
const MILLION = 1_000_000;
const WORK_ROW_LIMIT = 20;
const ROW_CHANGES = ["fixture-a", "fixture-b", "fixture-c", "fixture-e"] as const;

const A = "fixture-a/m1";
const B = "fixture-b/m2";
const C = "fixture-c/unpriced";
const D = "fixture-d/proxy";

type Spec = {
  change: string;
  model: string;
  tokens: { input?: number; output?: number; cacheRead?: number };
  phase?: PhaseKind;
  unit?: string;
  tier?: ModelTier;
  daysAgo: number;
};

const SCENARIO: readonly Spec[] = [
  {
    change: "fixture-a",
    model: A,
    tokens: { output: 4 * MILLION },
    phase: "build",
    tier: "broad",
    daysAgo: 1,
  },
  {
    change: "fixture-b",
    model: B,
    tokens: { output: 2 * MILLION },
    phase: "build",
    tier: "deep",
    daysAgo: 2,
  },
  {
    change: "fixture-c",
    model: A,
    tokens: { output: MILLION },
    phase: "plan",
    tier: "broad",
    daysAgo: 3,
  },
  {
    change: "fixture-c",
    model: A,
    tokens: { input: 600_000, cacheRead: 1_400_000 },
    phase: "build",
    unit: "fixture-u1",
    tier: "broad",
    daysAgo: 1,
  },
  { change: "fixture-d", model: C, tokens: { input: 500_000 }, daysAgo: 1 },
  {
    change: "fixture-d",
    model: D,
    tokens: { output: MILLION },
    phase: "build",
    tier: "broad",
    daysAgo: 1,
  },
  {
    change: "fixture-d",
    model: B,
    tokens: { output: MILLION },
    phase: "build",
    tier: "deep",
    daysAgo: 10,
  },
];

const PROJECTS = [
  { key: "p1", name: "acme/demo" },
  { key: "p2", name: "acme/other" },
  { key: "p3", name: "acme/empty" },
] as const;

const CHANGES = [
  { key: "fixture-a", project: "p1" },
  { key: "fixture-b", project: "p1" },
  { key: "fixture-c", project: "p1" },
  { key: "fixture-e", project: "p1" },
  { key: "fixture-d", project: "p2" },
] as const;

const MERGED = [
  { change: "fixture-a", daysAgo: 2 },
  { change: "fixture-b", daysAgo: 3 },
] as const;

async function restoreSettings(ports: UsageSeedPorts): Promise<void> {
  const current = await ports.settings.get();
  if (current.value.retentionDays === FIXTURE_RETENTION_DAYS) return;
  const updated = await ports.settings.update(current.version, {
    retentionDays: FIXTURE_RETENTION_DAYS,
  });
  if (!updated.ok) throw new Error(updated.error.message);
}

async function restorePrices(ports: UsageSeedPorts): Promise<void> {
  const fixtureOverrides: readonly string[] = [A, B];
  const listed = await ports.prices.list();
  for (const { modelId } of listed.overrides) {
    if (modelId.startsWith("fixture-") && !fixtureOverrides.includes(modelId)) {
      await ports.prices.removeOverride(modelId);
    }
  }
  for (const { from } of listed.aliases) {
    if (from.startsWith("fixture-") && from !== D) await ports.prices.removeAlias(from);
  }
  const rate = { input: 1, output: 1, cacheRead: 1, cacheWrite: 1 };
  for (const modelId of [A, B]) {
    const set = await ports.prices.setOverride({ modelId, rates: rate });
    if (!set.ok) throw new Error(set.error.message);
  }
  const alias = await ports.prices.setAlias({ from: D, to: A });
  if (!alias.ok) throw new Error(alias.error.message);
}

/** Puts the fixture prices and retention back; used by seeding and by `resetFixture`. */
export async function restoreFixturePricing(ports: UsageSeedPorts): Promise<void> {
  await restoreSettings(ports);
  await restorePrices(ports);
}

function recordOf(
  n: number,
  spec: Spec,
  now: Date,
  projectId: ProjectId,
  changeId: ChangeId | undefined,
): UsageRecord {
  const { input = 0, output = 0, cacheRead = 0 } = spec.tokens;
  return {
    id: idOf("usage-record", `fixture-usage-${n}`),
    at: new Date(now.getTime() - spec.daysAgo * DAY_MS),
    projectId,
    ...(changeId === undefined ? {} : { changeId }),
    ...(spec.unit === undefined ? {} : { unitId: idOf("unit", spec.unit) }),
    role: "implementer",
    ...(spec.phase === undefined ? {} : { phaseKind: spec.phase }),
    modelId: spec.model,
    ...(spec.tier === undefined ? {} : { tier: spec.tier }),
    tokens: { input, output, cacheRead, cacheWrite: 0 },
    durationMs: 1000,
  };
}

function dailyRecords(days: number, now: Date, projectId: ProjectId): UsageRecord[] {
  return Array.from({ length: days }, (_, i) =>
    recordOf(
      i + 1,
      { change: "", model: A, tokens: { output: MILLION }, daysAgo: i + 1 },
      now,
      projectId,
      undefined,
    ),
  );
}

async function record(ports: UsageSeedPorts, r: UsageRecord): Promise<void> {
  const saved = await ports.usage.record(r);
  if (saved.ok) return;
  // `conflict`: the id is already stored, which counts as done; any other refusal is a defect.
  const code: string = saved.error.code;
  if (code === "conflict") return;
  throw new Error(saved.error.message);
}

/** Seeds the fixed usage scenario (design D11) and returns what the fixture hosts need. */
export async function seedUsageScenario(
  ports: UsageSeedPorts,
  opts: { days?: 1 | 20 } = {},
): Promise<SeededUsage & { targets: ReadonlyMap<string, CostTarget> }> {
  const projects = new Map<string, ProjectId>();
  for (const p of PROJECTS) projects.set(p.key, await ports.addProject(p.name));
  const changes = new Map<string, { id: ChangeId; projectId: ProjectId }>();
  for (const c of CHANGES) {
    const projectId = projects.get(c.project);
    if (projectId === undefined) throw new Error(`unknown fixture project ${c.project}`);
    changes.set(c.key, { id: await ports.createChange(projectId, c.key, c.key), projectId });
  }
  await ports.clearUsage([...projects.values()]);
  await restoreFixturePricing(ports);

  const now = ports.clock.now();
  const demo = projects.get("p1");
  if (demo === undefined) throw new Error("fixture project missing");
  if (opts.days === undefined) {
    let n = 0;
    for (const spec of SCENARIO) {
      const change = changes.get(spec.change);
      if (change === undefined) throw new Error(`unknown fixture change ${spec.change}`);
      await record(ports, recordOf(++n, spec, now, change.projectId, change.id));
    }
    await ports.emit(
      MERGED.flatMap(({ change, daysAgo }): DomainEvent[] => {
        const found = changes.get(change);
        if (found === undefined) return [];
        return [
          {
            id: idOf("event", `fixture-merged-${change}`),
            type: "change.merged",
            occurredAt: new Date(now.getTime() - daysAgo * DAY_MS),
            projectId: found.projectId,
            payload: { changeId: found.id, sha: `fixture-sha-${change}` },
          },
        ];
      }),
    );
  } else {
    for (const r of dailyRecords(opts.days, now, demo)) await record(ports, r);
  }

  const targets = new Map<string, CostTarget>();
  const target = (key: string): CostTarget => {
    const found = changes.get(key);
    if (found === undefined) throw new Error(`unknown fixture change ${key}`);
    return { projectId: found.projectId, changeId: found.id };
  };
  targets.set("cost-c", target("fixture-c"));
  targets.set("cost-empty", target("fixture-e"));
  for (let n = 1; n <= WORK_ROW_LIMIT; n++) {
    targets.set(`rc-rel${n}`, target(ROW_CHANGES[(n - 1) % ROW_CHANGES.length] ?? "fixture-a"));
  }

  return {
    projects: PROJECTS.flatMap((p) => {
      const id = projects.get(p.key);
      return id === undefined ? [] : [{ id, name: p.name }];
    }),
    changes: CHANGES.flatMap((c) => {
      const found = changes.get(c.key);
      return found === undefined ? [] : [{ id: found.id, name: c.key, projectId: found.projectId }];
    }),
    targets,
  };
}
