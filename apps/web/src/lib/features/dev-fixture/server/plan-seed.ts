import type { ChangeId, DocId, ProjectId } from "@livespec/contracts";
import { formatChip, type Reference } from "@livespec/references";
import { sha256Digest, type Unit, type UnitContract, type UnitPlan } from "@livespec/units";
import { unitPlanReference } from "#lib/server/composition/change-agent/draft-references.ts";
import type { RequestStep } from "../schemas/request-seed.ts";
import { unwrap } from "./board-seed-steps.ts";
import type { RequestSeedPorts } from "./request-seed-ports.ts";
import { scenario } from "./specs-seed.ts";

export type PlanScenario = "plan-gate" | "plan-gate-gap" | "plan-gate-large" | "plan-gate-limits";

type Target = Readonly<{ projectId: ProjectId; changeId: ChangeId }>;

type Requirement = Readonly<{ name: string; scenarios: readonly string[] }>;

type Covered = Readonly<{ requirement: string; name: string }>;

type UnitSpec = Readonly<{
  name: string;
  files: readonly string[];
  depends?: readonly string[];
  scenarios: readonly Covered[];
  tags: Unit["classification"]["tags"];
}>;

const BASE_SHA = "3f2a9c1d5e7b";
const OUTPUT = "expected 429, received 200\n 1 fail";

const ADDRESS = "Client address";
const TRUSTED = "Header trusted";
const MISSING = "Header missing";

const SMALL: readonly Requirement[] = [{ name: ADDRESS, scenarios: [TRUSTED, MISSING] }];

const on = (name: string): Covered => ({ requirement: ADDRESS, name });

const API: UnitSpec = {
  name: "api",
  files: ["src/limits/api.ts", "migrations/001_limits.sql"],
  scenarios: [on(TRUSTED)],
  tags: ["backend", "data"],
};

const form = (scenarios: readonly Covered[]): UnitSpec => ({
  name: "form",
  files: ["web/Form.svelte"],
  depends: ["api"],
  scenarios,
  tags: ["frontend"],
});

const plain = (name: string, scenarios: readonly Covered[]): UnitSpec => ({
  name,
  files: [`src/limits/${name}.ts`],
  scenarios,
  tags: ["backend"],
});

/** Units over the limit of eight, `api` and `form` among them. */
const OVER_LIMIT = 9;
const LARGE = { units: 20, requirements: 12, perRequirement: 5, perUnit: 3 } as const;

const numbered = (count: number) => Array.from({ length: count }, (_, i) => i + 1);

const largeRequirements: readonly Requirement[] = numbered(LARGE.requirements).map((n) => ({
  name: `Limit rule ${n}`,
  scenarios: numbered(LARGE.perRequirement).map((m) => `Rule ${n} case ${m}`),
}));

const largeUnits = (): readonly UnitSpec[] => {
  const all = largeRequirements.flatMap(({ name: requirement, scenarios }) =>
    scenarios.map((name): Covered => ({ requirement, name })),
  );
  return numbered(LARGE.units).map((n) =>
    plain(`unit-${n}`, all.slice((n - 1) * LARGE.perUnit, n * LARGE.perUnit)),
  );
};

const PLANS: Record<
  PlanScenario,
  { requirements: readonly Requirement[]; units: () => readonly UnitSpec[] }
> = {
  "plan-gate": { requirements: SMALL, units: () => [API, form([on(MISSING)])] },
  "plan-gate-gap": { requirements: SMALL, units: () => [API, form([])] },
  "plan-gate-limits": {
    requirements: SMALL,
    units: () => [
      API,
      form([on(MISSING)]),
      ...numbered(OVER_LIMIT - 2).map((n) => plain(`part-${n}`, [on(TRUSTED)])),
    ],
  },
  "plan-gate-large": { requirements: largeRequirements, units: largeUnits },
};

/** Adds the requirements to the capability `rate-limit` in the delta of the change. */
async function writeDelta(
  { specs }: RequestSeedPorts,
  { projectId, changeId }: Target,
  requirements: readonly Requirement[],
): Promise<ReadonlyMap<string, DocId>> {
  const living = await specs.docs.living(projectId);
  const capability = living.find((i) => i.kind === "capability" && i.content.name === "rate-limit");
  if (capability === undefined) throw new Error("seed: no capability rate-limit");
  const ids = new Map<string, DocId>();
  for (const { name, scenarios } of requirements) {
    const content = {
      capabilityId: capability.id,
      name,
      text: "Requests SHALL be capped.",
      scenarios: scenarios.map((each) => scenario(each)),
    };
    const written = await specs.docs.writeDelta({
      projectId,
      changeId,
      op: "add",
      kind: "requirement",
      content,
    });
    ids.set(name, unwrap(written).itemId);
  }
  return ids;
}

const contractOf = (spec: UnitSpec, ids: ReadonlyMap<string, DocId>): UnitContract => {
  const scenarios = spec.scenarios.map(({ requirement, name }) => {
    const requirementId = ids.get(requirement);
    if (requirementId === undefined) throw new Error(`seed: no requirement ${requirement}`);
    return { requirementId, name };
  });
  const covered = scenarios.map((s) => s.requirementId);
  return {
    covers: [...new Set(covered.length > 0 ? covered : ids.values())],
    scenarios,
    files: spec.files,
    depends: spec.depends ?? [],
    verify: `bun test src/limits/${spec.name}.test.ts`,
  };
};

const withContract = (unit: Unit, contract: UnitContract): Unit => ({
  ...unit,
  contract,
  digest: sha256Digest(contract),
  version: unit.version + 1,
});

async function announce(
  ports: RequestSeedPorts,
  { projectId, changeId }: Target,
  version: number,
): Promise<void> {
  const base = { id: ports.ids.next("event"), occurredAt: ports.clock.now(), projectId };
  await ports.publish([{ ...base, type: "units.changed", payload: { changeId, version } }]);
}

/** Stores a running base run of the unit on the plan's base and announces it. */
async function startRun(
  ports: RequestSeedPorts,
  { projectId, changeId }: Target,
  { name, verify }: Readonly<{ name: string; verify: string }>,
): Promise<void> {
  ports.clock.tick();
  const id = ports.ids.next("verify-run");
  const ref = { root: "/fixture", owner: "acme", repo: "fixture", change: changeId };
  await ports.runs.insert({
    id,
    projectId,
    changeId,
    targetKind: "base",
    target: { kind: "base", ref, unit: name, base: BASE_SHA },
    baseSha: BASE_SHA,
    command: verify,
    timeoutMs: 60_000,
    state: "running",
    outputTail: "",
    startedAt: ports.clock.now(),
  });
  const base = { id: ports.ids.next("event"), occurredAt: ports.clock.now(), projectId };
  await ports.publish([{ ...base, type: "verify.started", payload: { runId: id, changeId } }]);
}

/** Ends the running base run of the unit as red and announces it. */
async function endRun(
  ports: RequestSeedPorts,
  { projectId, changeId }: Target,
  name: string,
  outputTail = OUTPUT,
): Promise<void> {
  const run = (await ports.runs.listByChange(changeId)).find(
    (r) => r.state === "running" && r.target.kind === "base" && r.target.unit === name,
  );
  if (run === undefined) throw new Error(`fixture: no running base run of ${name}`);
  ports.clock.tick();
  await ports.runs.finish(run.id, {
    outcome: "red",
    exitCode: 1,
    durationMs: 1,
    outputTail,
    finishedAt: ports.clock.now(),
  });
  const base = { id: ports.ids.next("event"), occurredAt: ports.clock.now(), projectId };
  const payload = { runId: run.id, changeId, outcome: "red" } as const;
  await ports.publish([{ ...base, type: "verify.finished", payload }]);
}

/** Stores an unlocked plan of the units, each with a base run that ended red. */
async function storePlan(
  ports: RequestSeedPorts,
  target: Target,
  specs: readonly UnitSpec[],
  ids: ReadonlyMap<string, DocId>,
): Promise<Readonly<{ plan: UnitPlan; units: readonly Unit[] }>> {
  const { projectId, changeId } = target;
  const change = unwrap(await ports.steps.changes.get(changeId));
  const plan = {
    changeId,
    projectId,
    changeName: change.name,
    version: 1,
    revision: 1,
    revisedAt: ports.clock.now(),
    baseSha: BASE_SHA,
  };
  const units = specs.map((spec, position): Unit => {
    const contract = contractOf(spec, ids);
    return {
      id: ports.ids.next("unit"),
      changeId,
      name: spec.name,
      version: 1,
      position,
      contract,
      classification: {
        difficulty: "medium",
        tags: spec.tags,
        buildMode: "subagent",
        buildModeBy: "rules",
      },
      digest: sha256Digest(contract),
      dropped: false,
      budgetFrom: 0,
    };
  });
  if (!(await ports.units.savePlan(plan, 0))) throw new Error("seed: the plan is already stored");
  await ports.units.putUnits(units);
  await announce(ports, target, plan.version);
  for (const unit of units) {
    await startRun(ports, target, { name: unit.name, verify: unit.contract.verify });
    await endRun(ports, target, unit.name);
  }
  return { plan, units };
}

/**
 * Stores the spec delta, the plan and the base runs of `scenarioName` for the change, whose plan
 * approval is then checked for real; returns what its Plan gate cites besides the change.
 */
export async function seedPlan(
  ports: RequestSeedPorts,
  target: Target,
  scenarioName: PlanScenario,
): Promise<readonly Reference[]> {
  const { requirements, units: specs } = PLANS[scenarioName];
  const ids = await writeDelta(ports, target, requirements);
  const { plan, units } = await storePlan(ports, target, specs(), ids);
  ports.checkPlan(target.changeId);
  return [
    unitPlanReference(target.changeId, plan.revision),
    ...units.map(({ id, version }): Reference => ({ kind: "unit", id, version })),
  ];
}

type Stored = Readonly<{ plan: UnitPlan; units: readonly Unit[] }>;

async function storedPlan({ units }: RequestSeedPorts, changeId: ChangeId): Promise<Stored> {
  const plan = await units.plan(changeId);
  if (plan === undefined) throw new Error(`fixture: no plan of change ${changeId}`);
  return { plan, units: await units.units(changeId) };
}

function unitNamed({ units }: Stored, name: string): Unit {
  const unit = units.find((u) => u.name === name && !u.dropped);
  if (unit === undefined) throw new Error(`fixture: no unit ${name}`);
  return unit;
}

type PlanEdit = Extract<RequestStep, { kind: "write-plan" }>["edit"];

const MARKED_CHIP = formatChip("cap", {
  kind: "issue",
  id: "12",
  version: 1,
});

/** A unit name and output that hold HTML and a reference chip. */
const MARKED = {
  name: `<b>form</b> ${MARKED_CHIP}`,
  output: `<img src=x> <b>1 fail</b> ${MARKED_CHIP}`,
};

/** The units each edit rewrites. `gap` uncovers `Header missing`; `remove-unit` drops `form`. */
const EDITS: Record<PlanEdit, (stored: Stored) => readonly Unit[]> = {
  gap: (stored) => {
    const unit = unitNamed(stored, "form");
    const scenarios = unit.contract.scenarios.filter((s) => s.name !== MISSING);
    return [withContract(unit, { ...unit.contract, scenarios })];
  },
  "remove-unit": (stored) => {
    const api = unitNamed(stored, "api");
    const removed = unitNamed(stored, "form");
    const scenarios = [...api.contract.scenarios, ...removed.contract.scenarios];
    return [
      withContract(api, { ...api.contract, scenarios }),
      { ...removed, dropped: true, version: removed.version + 1 },
    ];
  },
  amend: (stored) => {
    const unit = unitNamed(stored, "api");
    const files = [...unit.contract.files, "src/limits/headers.ts"];
    return [withContract(unit, { ...unit.contract, files })];
  },
  markup: (stored) => {
    const unit = unitNamed(stored, "form");
    const tags = [...unit.classification.tags, "data"] as const;
    const classification = { ...unit.classification, tags };
    return [{ ...unit, name: MARKED.name, classification, version: unit.version + 1 }];
  },
};

/** Writes the plan of the change again, as its agent would: the next revision, revised now. */
export async function rewritePlan(
  ports: RequestSeedPorts,
  target: Target,
  edit: PlanEdit,
): Promise<void> {
  const stored = await storedPlan(ports, target.changeId);
  const written = EDITS[edit](stored);
  ports.clock.tick();
  const { plan } = stored;
  const next = {
    ...plan,
    version: plan.version + 1,
    revision: plan.revision + 1,
    revisedAt: ports.clock.now(),
  };
  if (!(await ports.units.savePlan(next, plan.version))) throw new Error("fixture: plan moved");
  await ports.units.putUnits(written);
  if (edit === "markup") {
    for (const unit of written) {
      await startRun(ports, target, { name: unit.name, verify: unit.contract.verify });
      await endRun(ports, target, unit.name, MARKED.output);
    }
  }
  await announce(ports, target, next.version);
}

/** Starts a base run of the unit again, or ends the one that is running. */
export async function driveBaseRun(
  ports: RequestSeedPorts,
  target: Target,
  { unit, state }: Extract<RequestStep, { kind: "base-run" }>,
): Promise<void> {
  if (state === "red") return endRun(ports, target, unit);
  const { contract } = unitNamed(await storedPlan(ports, target.changeId), unit);
  await startRun(ports, target, { name: unit, verify: contract.verify });
}
