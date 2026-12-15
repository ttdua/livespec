import type { ChangeRepository } from "@livespec/changes";
import type { BuildModeDecision, ModelRef, ProjectMode } from "@livespec/contracts";
import { decideBuildMode } from "@livespec/decider";
import type { DecisionContext, DeciderList } from "@livespec/decider-system-one/server";
import type { ModelPools } from "@livespec/model-pools/server";
import type { ProjectService } from "@livespec/projects";
import type { SessionRepository } from "@livespec/session-pool";
import type { BuildModeAdvisor } from "@livespec/units";

export type AdvisorDeps = {
  readonly deciders: Pick<DeciderList, "decideBuildMode">;
  readonly changes: Pick<ChangeRepository, "get">;
  readonly projects: Pick<ProjectService, "get">;
  readonly sessions: Pick<SessionRepository, "find">;
  readonly pools: Pick<ModelPools, "offeredEfforts">;
};

type AdviceRequest = Parameters<BuildModeAdvisor["decide"]>[0];
type Advice = Awaited<ReturnType<BuildModeAdvisor["decide"]>>;

/** Unknown facts of the main session (design D12): no context used, a fitting model. */
const MAIN_CONTEXT_USAGE = 0;
const MAIN_FIT = 1;

type MainFacts = { readonly mode: ProjectMode; readonly mainModel: ModelRef };

/** The change's main session model when known, else the project's orchestrator model. */
async function mainFacts(deps: AdvisorDeps, req: AdviceRequest): Promise<MainFacts | undefined> {
  const project = await deps.projects.get(req.projectId);
  if (!project.ok) return undefined;
  const { mode, orchestratorModel } = project.value.settings.value;
  const change = await deps.changes.get(req.changeId);
  const sessionId = change?.state.stage === "started" ? change.state.mainSession : undefined;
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
    fixRound: 0,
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

async function askDeciders(deps: AdvisorDeps, req: AdviceRequest): Promise<Advice | undefined> {
  const facts = await mainFacts(deps, req);
  if (facts === undefined) return undefined;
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
  if (!decided.ok) return undefined;
  return {
    buildMode: decided.value.value.buildMode,
    source: decided.value.source === "decider" ? "decider" : "rules",
  };
}

/**
 * Build modes from the decider list with the decider rules as fallback; never rejects: any
 * failure (unknown project, decider error) answers with the rules.
 */
export function buildModeAdvisorOf(deps: AdvisorDeps): BuildModeAdvisor {
  return {
    decide: async (req) => {
      try {
        const advised = await askDeciders(deps, req);
        if (advised !== undefined) return advised;
      } catch {
        // Fall through to the rules.
      }
      return { buildMode: rulesOf(req).buildMode, source: "rules" };
    },
  };
}
