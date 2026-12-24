import {
  domainError,
  err,
  ok,
  parseId,
  type AgentId,
  type DomainError,
  type Effort,
  type Logger,
  type ModelRef,
  type Result,
} from "@livespec/contracts";
import {
  offeredEfforts,
  sameCommandLine,
  type CheckResult,
  type NewAgentInput,
  type WorkerAgent,
  type WorkerModel,
} from "@livespec/model-pools";
import type { ModelPools } from "@livespec/model-pools/server";
import { errorName, type KnownRuntime } from "@livespec/session-pool";
import { modelIssues, runtimeIssues, type FormIssue } from "../domain/messages.ts";
import {
  CUSTOM_RUNTIME_KEY,
  modelPatchOf,
  notUsedReason,
  SCORED_TAGS,
  type ModelValues,
  type UnusedReason,
} from "../domain/worker-pool.ts";
import type { ModelForm, RuntimeAddForm, RuntimeEditForm } from "../schemas/worker-pool.schema.ts";
import type { PoolsStamps } from "./pools-stamps.ts";

export type ModelView = ModelValues & {
  readonly agentId: string;
  readonly modelId: string;
  readonly available: boolean;
  readonly efforts: readonly Effort[];
  readonly tierSource: NonNullable<WorkerModel["tierSource"]> | null;
  readonly scoresSource: NonNullable<WorkerModel["scoresSource"]> | null;
  readonly breaksCacheSource: NonNullable<WorkerModel["breaksCacheSource"]> | null;
  readonly used: boolean;
  /** `null` for a used model, and when a write between the reads left no reason to name. */
  readonly reason: UnusedReason | null;
};

export type WorkerRuntimeView = Omit<WorkerAgent, "lastCheck"> & {
  readonly lastCheck: CheckResult | null;
  readonly models: readonly ModelView[];
};

export type WorkerPoolView = {
  readonly version: string;
  readonly choices: readonly { key: string; label: string; added: boolean }[];
  readonly runtimes: readonly WorkerRuntimeView[];
};

export type WorkerPoolDeps = {
  readonly pools: Pick<
    ModelPools,
    | "listAgents"
    | "listModels"
    | "eligibleModels"
    | "addAgent"
    | "editAgent"
    | "checkAgent"
    | "editModel"
  >;
  readonly stamps: Pick<PoolsStamps, "stamp">;
  readonly known: readonly KnownRuntime[];
  readonly logger: Logger;
};

type Done = Promise<Result<void, FormIssue[]>>;

const CUSTOM_CHOICE = { key: CUSTOM_RUNTIME_KEY, label: "Custom" };
/** The session limit of a known runtime when it is added. */
const KNOWN_RUNTIME_SESSION_LIMIT = 1;

const refKey = (ref: ModelRef): string => JSON.stringify([ref.agentId, ref.modelId]);

function modelView(agent: WorkerAgent, model: WorkerModel, used: boolean): ModelView {
  return {
    agentId: model.ref.agentId,
    modelId: model.ref.modelId,
    available: model.available,
    efforts: offeredEfforts(model.thinkingLevels),
    enabled: model.enabled,
    tier: model.tier ?? null,
    tierSource: model.tierSource ?? null,
    scores: model.scores ?? {},
    scoresSource: model.scoresSource ?? null,
    breaksCache: model.breaksCache ?? null,
    breaksCacheSource: model.breaksCacheSource ?? null,
    sessionLimit: model.sessionLimit ?? null,
    used,
    reason: used ? null : notUsedReason(agent, model),
  };
}

/**
 * The runtimes with their models, after one `listAgents`, `listModels` and `eligibleModels` call.
 * A model is used when `eligibleModels` holds it, frontier ones included.
 */
export async function workerPoolView(d: WorkerPoolDeps): Promise<WorkerPoolView> {
  const version = d.stamps.stamp("worker");
  const [agents, models, eligible] = await Promise.all([
    d.pools.listAgents(),
    d.pools.listModels(),
    d.pools.eligibleModels({ role: "main", frontierAllowed: true }),
  ]);
  const used = new Set(eligible.map((c) => refKey(c.model)));
  const added = new Set<string>(agents.map((a) => a.id));
  return {
    version,
    choices: [
      ...d.known.map((r) => ({ key: r.profile, label: r.label, added: added.has(r.profile) })),
      { ...CUSTOM_CHOICE, added: false },
    ],
    runtimes: agents.map((agent) => ({
      ...agent,
      lastCheck: agent.lastCheck ?? null,
      models: models
        .filter((m) => m.ref.agentId === agent.id)
        .map((m) => modelView(agent, m, used.has(refKey(m.ref)))),
    })),
  };
}

const runtimeGone = () => err(runtimeIssues(domainError("agent-not-found", "no such runtime")));

/** A check that throws must not lose the stored edit, so it is only logged. */
async function checkAfterSave(d: WorkerPoolDeps, id: AgentId): Promise<void> {
  try {
    await d.pools.checkAgent(id);
  } catch (error) {
    d.logger.error("runtime check failed after save", {
      "agent.id": id,
      error: errorName(error),
    });
  }
}

type Added = { readonly field: "runtime" | "id"; readonly input: NewAgentInput };

function newRuntime(known: readonly KnownRuntime[], form: RuntimeAddForm): Added | undefined {
  if (form.runtime === CUSTOM_RUNTIME_KEY) {
    const { id = "", command = "", args, skillDelivery = "", sessionLimit = 0 } = form;
    return { field: "id", input: { id, command, args, skillDelivery, sessionLimit } };
  }
  const runtime = known.find((r) => r.profile === form.runtime);
  if (runtime === undefined) return undefined;
  const { profile, command, args, skillDelivery } = runtime;
  return {
    field: "runtime",
    input: {
      id: profile,
      command,
      args,
      skillDelivery,
      sessionLimit: KNOWN_RUNTIME_SESSION_LIMIT,
    },
  };
}

/** Stores the chosen runtime and runs its start check; a failed check keeps the runtime. */
export async function addRuntime(d: WorkerPoolDeps, form: RuntimeAddForm): Done {
  const added = newRuntime(d.known, form);
  if (added === undefined) return runtimeGone();
  const stored = await d.pools.addAgent(added.input);
  if (!stored.ok) {
    return err(runtimeIssues(stored.error, { field: added.field, id: added.input.id }));
  }
  await checkAfterSave(d, stored.value.id);
  return ok(undefined);
}

const refusedWith = <T>(
  result: Result<T, DomainError<string>>,
  issues: (error: DomainError<string>) => FormIssue[],
): Result<void, FormIssue[]> => (result.ok ? ok(undefined) : err(issues(result.error)));

/** Saves the runtime and runs the start check again when its command or arguments changed. */
export async function editRuntime(d: WorkerPoolDeps, { agentId, ...patch }: RuntimeEditForm): Done {
  const before = (await d.pools.listAgents()).find((a) => a.id === agentId);
  if (before === undefined) return runtimeGone();
  const edited = await d.pools.editAgent(before.id, patch);
  if (!edited.ok) return err(runtimeIssues(edited.error));
  if (!sameCommandLine(before, edited.value)) await checkAfterSave(d, before.id);
  return ok(undefined);
}

export async function switchRuntime(
  d: WorkerPoolDeps,
  { agentId, enabled }: { agentId: string; enabled: boolean },
): Done {
  const id = parseId("agent", agentId);
  if (!id.ok) return runtimeGone();
  return refusedWith(await d.pools.editAgent(id.value, { enabled }), runtimeIssues);
}

export async function checkRuntime(d: WorkerPoolDeps, { agentId }: { agentId: string }): Done {
  const id = parseId("agent", agentId);
  if (!id.ok) return runtimeGone();
  return refusedWith(await d.pools.checkAgent(id.value), runtimeIssues);
}

function submittedValues(form: ModelForm): ModelValues {
  const values = new Map(form.scores.map((s) => [s.tag, s.value]));
  return {
    enabled: form.enabled,
    tier: form.tier === "" ? null : form.tier,
    sessionLimit: form.sessionLimit ?? null,
    breaksCache: form.breaksCache === "" ? null : form.breaksCache === "true",
    scores: Object.fromEntries(
      SCORED_TAGS.flatMap((tag) => {
        const value = values.get(tag);
        return value === undefined ? [] : [[tag, value]];
      }),
    ),
  };
}

/** Saves only what differs from the values the form was opened with. */
export async function saveModel(d: WorkerPoolDeps, form: ModelForm): Done {
  const patch = modelPatchOf(form.shown, submittedValues(form));
  if (!patch.ok) return patch;
  const agentId = parseId("agent", form.agentId);
  if (!agentId.ok) return err(modelIssues(domainError("model-not-found", "no such model")));
  const ref: ModelRef = { agentId: agentId.value, modelId: form.modelId };
  return refusedWith(await d.pools.editModel(ref, patch.value), modelIssues);
}
