import type { ChangeRepository } from "@livespec/changes";
import type { BuildModeDecision, Logger, ModelRef, ProjectMode } from "@livespec/contracts";
import { decideBuildMode } from "@livespec/decider";
import type { DecisionContext, DeciderList } from "@livespec/decider-system-one/server";
import type { ModelPools } from "@livespec/model-pools/server";
import type { ProjectService } from "@livespec/projects";
import { errorName, type SessionRepository } from "@livespec/session-pool";
import type { BuildModeAdvisor } from "@livespec/units";
import type { MainSessionReader } from "./main-sessions-reader.ts";

export type AdvisorDeps = {
  readonly deciders: Pick<DeciderList, "decideBuildMode">;
  readonly changes: Pick<ChangeRepository, "get">;
  readonly mains: MainSessionReader;
  readonly projects: Pick<ProjectService, "get">;
  readonly sessions: Pick<SessionRepository, "find">;
  readonly pools: Pick<ModelPools, "offeredEfforts">;
  readonly logger: Pick<Logger, "warn">;
};

type AdviceRequest = Parameters<BuildModeAdvisor["decide"]>[0];
type Advice = Awaited<ReturnType<BuildModeAdvisor["decide"]>>;

type Fallback = {
  readonly code: string;
  readonly error?: string;
  readonly failedEntries?: readonly string[];
};
type Asked =
  | { readonly kind: "advice"; readonly advice: Advice }
  | { readonly kind: "fallback"; readonly fallback: Fallback };

const FALLBACK_MESSAGE = "build mode decider failed, using the rules";

/** Unknown facts of the main session (design D12): no context used, a fitting model. */
const MAIN_CONTEXT_USAGE = 0;
const MAIN_FIT = 1;

type MainFacts = { readonly mode: ProjectMode; readonly mainModel: ModelRef };

/** The change's main session model when known, else the project's orchestrator model. */
async function mainFacts(
  deps: AdvisorDeps,
  req: AdviceRequest,
  settings: { readonly mode: ProjectMode; readonly orchestratorModel: ModelRef },
): Promise<MainFacts> {
  const { mode, orchestratorModel } = settings;
  const change = await deps.changes.get(req.changeId);
  const sessionId =
    change?.state.stage === "started" ? await deps.mains.current(req.changeId) : undefined;
  const session = sessionId === undefined ? undefined : await deps.sessions.find(sessionId);
  return { mode, mainModel: session?.model ?? orchestratorModel };
}

function rulesOf(req: AdviceRequest): BuildModeDecision {
  const { buildMode, rule } = decideBuildMode({
    setting: "auto",
    unitCount: req.unitCount,
    difficulty: req.difficulty,
    mainContextUsage: MAIN_CONTEXT_USAGE,
    mainFit: MAIN_FIT,
    fixRound: 1,
  });
  return { buildMode, reason: `rules: ${rule}` };
}

async function contextOf(
  deps: AdvisorDeps,
  req: AdviceRequest,
  facts: MainFacts,
): Promise<DecisionContext> {
  const offered = await deps.pools.offeredEfforts(facts.mainModel);
  return {
    projectId: req.projectId,
    changeId: req.changeId,
    mode: facts.mode,
    riskSignals: [],
    supportedEfforts: offered,
    sessionKind: "main",
    breaksCache: false,
    triggers: [],
    current: offered[0] ?? "medium",
    highest: offered.at(-1) ?? "max",
  };
}

async function askDeciders(deps: AdvisorDeps, req: AdviceRequest): Promise<Asked> {
  const project = await deps.projects.get(req.projectId);
  if (!project.ok) return { kind: "fallback", fallback: { code: project.error.code } };
  const facts = await mainFacts(deps, req, project.value.settings.value);
  const decided = await deps.deciders.decideBuildMode(
    {
      requestId: `unit:${req.unitId}:build-mode`,
      unitId: req.unitId,
      difficulty: req.difficulty,
      tags: req.tags,
      unitCount: req.unitCount,
      mainModel: facts.mainModel,
      mainContextUsage: MAIN_CONTEXT_USAGE,
    },
    await contextOf(deps, req, facts),
    () => rulesOf(req),
  );
  if (!decided.ok) return { kind: "fallback", fallback: { code: decided.error.code } };
  if (decided.value.source === "decider") {
    return {
      kind: "advice",
      advice: { buildMode: decided.value.value.buildMode, source: "decider" },
    };
  }
  const { failedEntries } = decided.value;
  if (failedEntries.length > 0) {
    return { kind: "fallback", fallback: { code: "no-answer", failedEntries } };
  }
  return {
    kind: "advice",
    advice: { buildMode: decided.value.value.buildMode, source: "rules" },
  };
}

/**
 * Build modes from the decider list with the decider rules as fallback; never rejects: any
 * failure (unknown project, decider error) answers with the rules and logs the fallback.
 */
export function buildModeAdvisorOf(deps: AdvisorDeps): BuildModeAdvisor {
  return {
    decide: async (req) => {
      let asked: Asked;
      try {
        asked = await askDeciders(deps, req);
      } catch (error) {
        asked = { kind: "fallback", fallback: { code: "threw", error: errorName(error) } };
      }
      if (asked.kind === "advice") return asked.advice;
      deps.logger.warn(FALLBACK_MESSAGE, {
        projectId: req.projectId,
        changeId: req.changeId,
        unitId: req.unitId,
        ...asked.fallback,
      });
      return { buildMode: rulesOf(req).buildMode, source: "rules" };
    },
  };
}
