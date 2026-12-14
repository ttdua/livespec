import { goto } from "$app/navigation";
import { resolve } from "$app/paths";
import { USAGE_WINDOWS } from "../domain/window.ts";
import {
  parsePageState,
  type ParamSource,
  toSearch,
  type UsagePageState,
} from "../domain/page-state.ts";
import { getUsageCosts, getUsageScopes, getWorkflowMetrics } from "../remote/usage.remote.ts";

export { USAGE_WINDOWS };

/** A change to the page state; `undefined` clears an optional filter. */
export type UsagePatch = {
  [K in keyof UsagePageState]?: UsagePageState[K] | undefined;
};

export interface UsagePage {
  readonly state: UsagePageState;
  /** Daily rows stacked by provider: Cost and Tokens views. */
  readonly costs: ReturnType<typeof getUsageCosts>;
  /** Rows of the chosen dimension: Breakdown view. */
  readonly breakdown: ReturnType<typeof getUsageCosts>;
  readonly metrics: ReturnType<typeof getWorkflowMetrics>;
  readonly scopes: ReturnType<typeof getUsageScopes>;
  /** The query instances currently shown, for single-flight refreshes. */
  readonly shown: readonly (
    | ReturnType<typeof getUsageCosts>
    | ReturnType<typeof getWorkflowMetrics>
  )[];
  select(patch: UsagePatch): Promise<void>;
}

const browserTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

class UsagePageState_ implements UsagePage {
  readonly state: UsagePageState;

  constructor(params: () => ParamSource) {
    this.state = $derived(parsePageState(params()));
  }

  get #filters() {
    const { projectId, changeId } = this.state;
    return {
      ...(projectId === undefined ? {} : { projectId }),
      ...(changeId === undefined ? {} : { changeId }),
    };
  }

  get costs() {
    return getUsageCosts({
      window: this.state.window,
      timeZone: browserTimeZone(),
      ...this.#filters,
      groupBy: "day",
      stackBy: "provider",
    });
  }

  get breakdown() {
    return getUsageCosts({
      window: this.state.window,
      timeZone: browserTimeZone(),
      ...this.#filters,
      groupBy: this.state.by,
    });
  }

  get metrics() {
    return getWorkflowMetrics({ window: this.state.window, ...this.#filters });
  }

  get scopes() {
    const { projectId } = this.state;
    return getUsageScopes(projectId === undefined ? {} : { projectId });
  }

  get shown() {
    return [this.state.view === "breakdown" ? this.breakdown : this.costs, this.metrics];
  }

  select = async (patch: UsagePatch): Promise<void> => {
    // A change belongs to one project: switching the project clears it.
    const switched = "projectId" in patch && patch.projectId !== this.state.projectId;
    const projectId = "projectId" in patch ? patch.projectId : this.state.projectId;
    const changeId = "changeId" in patch || switched ? patch.changeId : this.state.changeId;
    const next: UsagePageState = {
      view: patch.view ?? this.state.view,
      window: patch.window ?? this.state.window,
      by: patch.by ?? this.state.by,
      ...(projectId === undefined ? {} : { projectId }),
      ...(changeId === undefined ? {} : { changeId }),
    };
    await goto(resolve("/usage") + toSearch(next), { reset: false });
  };
}

export function useUsagePage(params: () => ParamSource): UsagePage {
  return new UsagePageState_(params);
}
