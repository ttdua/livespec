import { PROJECT_MODES, type SessionRole } from "@livespec/contracts";
import {
  creationGapByRole,
  creationPairs,
  loweredShare,
  raisedShare,
} from "../domain/tuning/creation.ts";
import { flipFlopShare } from "../domain/tuning/margin.ts";
import { effortMix, noopShare, rulesFallbackShare, tierMix } from "../domain/tuning/mix.ts";
import { effortSamples, tierSamples, type TierSample } from "../domain/tuning/samples.ts";
import type {
  ModeInput,
  QualityReport,
  StepInput,
  TierShares,
  TuningState,
} from "../domain/tuning/types.ts";
import type { EffortParameters } from "../domain/effort-params.ts";
import type { TierParameters } from "../domain/tier-params.ts";
import { loadTuningData } from "./tuning-step.ts";
import type { TuningServiceDeps } from "./tuning-types.ts";

type Mix = Readonly<Record<string, number>>;
type Data = Omit<StepInput, "awaiting">;

export type ModeOverview = {
  readonly mode: ModeInput["mode"];
  readonly effort: EffortParameters;
  readonly tier: TierParameters;
  readonly targets: ModeInput["targets"];
  readonly windows: {
    readonly effort: number;
    readonly tier: number;
    readonly frontierOffered: number;
  };
  readonly mix: {
    readonly effort: Mix;
    readonly tier: Mix;
    readonly tierByRole: Readonly<Partial<Record<SessionRole, Mix>>>;
  };
  readonly states: readonly TuningState[];
  readonly shares: {
    readonly rulesFallback: number;
    readonly noop: number;
    readonly flipFlop?: number;
    readonly raisedAtNextMilestone?: number;
    readonly loweredAtNextMilestone?: number;
  };
  readonly creationGapByRole: Readonly<Partial<Record<SessionRole, number>>>;
};

export type TuningOverview = {
  readonly modes: readonly ModeOverview[];
  readonly quality?: QualityReport;
};

function tierByRole(
  samples: readonly TierSample[],
  p: TierParameters,
): Partial<Record<SessionRole, TierShares>> {
  const byRole: Partial<Record<SessionRole, TierShares>> = {};
  for (const [role, group] of Map.groupBy(samples, (s) => s.role)) {
    if (role !== undefined) byRole[role] = tierMix(group, p).shares;
  }
  return byRole;
}

function sharesOf(m: ModeInput, input: Data): ModeOverview["shares"] {
  const flip = flipFlopShare(m.decisions, input.policy.window);
  const pairs = creationPairs(m.decisions);
  const raised = raisedShare(pairs);
  const lowered = loweredShare(pairs);
  return {
    rulesFallback: rulesFallbackShare(m.decisions),
    noop: noopShare(m.decisions),
    ...(flip.count === 0 ? {} : { flipFlop: flip.share }),
    ...(raised === undefined ? {} : { raisedAtNextMilestone: raised }),
    ...(lowered === undefined ? {} : { loweredAtNextMilestone: lowered }),
  };
}

/** The overview of one mode, computed from the step input. */
export function modeOverview(m: ModeInput, input: Data): ModeOverview {
  const efforts = effortSamples(m.decisions, input.policy.window);
  const tiers = tierSamples(m.decisions, input.policy.window);
  const tier = tierMix(tiers, m.tier);
  return {
    mode: m.mode,
    effort: m.effort,
    tier: m.tier,
    targets: m.targets,
    windows: { effort: efforts.length, tier: tiers.length, frontierOffered: tier.frontierOffered },
    mix: {
      effort: effortMix(efforts, m.effort),
      tier: tier.shares,
      tierByRole: tierByRole(tiers, m.tier),
    },
    states: input.states.filter((s) => s.mode === m.mode),
    shares: sharesOf(m, input),
    creationGapByRole: creationGapByRole(creationPairs(m.decisions)),
  };
}

/** The oldest decision instant of every mode, or `now` when there is none. */
function spanStart(input: Data): Date {
  const times = input.modes.flatMap((m) => m.decisions.map((d) => d.occurredAt.getTime()));
  return times.length === 0 ? input.now : new Date(Math.min(...times));
}

/** Every mode's tuning state and the shown quality, in a fixed number of reads. */
export async function overview(deps: TuningServiceDeps): Promise<TuningOverview> {
  const input = await loadTuningData(deps);
  const read = await deps.quality.builderQuality({ from: spanStart(input), to: input.now });
  if (!read.ok) deps.logger.warn("tuning quality read failed", { code: read.error.code });
  const modes = PROJECT_MODES.flatMap((mode) => {
    const m = input.modes.find((x) => x.mode === mode);
    return m === undefined ? [] : [modeOverview(m, input)];
  });
  return { modes, ...(read.ok ? { quality: read.value } : {}) };
}
