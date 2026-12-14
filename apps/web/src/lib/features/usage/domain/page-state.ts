import { parseId } from "@livespec/contracts";
import type { UsageGrouping } from "@livespec/usage";
import { USAGE_WINDOWS, type UsageWindow } from "./window.ts";

export const USAGE_VIEWS = ["cost", "tokens", "breakdown"] as const;
export type UsageView = (typeof USAGE_VIEWS)[number];

export type BreakdownDimension = Exclude<UsageGrouping, "day">;

/** The groupings but `day`; declared here so the client bundle needs no runtime import of `@livespec/usage`. */
export const BREAKDOWN_DIMENSIONS = [
  "provider",
  "agent",
  "model",
  "tier",
  "role",
  "project",
  "change",
  "phase",
] as const satisfies readonly BreakdownDimension[];

/** The dimension named by a form value, if it is one. */
export const parseDimension = (raw: string): BreakdownDimension | undefined =>
  BREAKDOWN_DIMENSIONS.find((d) => d === raw);

export type UsagePageState = {
  view: UsageView;
  window: UsageWindow;
  by: BreakdownDimension;
  projectId?: string;
  changeId?: string;
};

/** Anything that reads query parameters: `URLSearchParams` or SvelteKit's read-only view. */
export type ParamSource = Pick<URLSearchParams, "get">;

const DEFAULTS = { view: "cost", window: "7d", by: "provider" } as const;

const pick = <T extends string>(options: readonly T[], raw: string | null): T | undefined =>
  options.find((o) => o === raw);

/** Ids are minted as random UUIDs; anything else in a link is a malformed filter. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const idParam = (kind: "project" | "change", raw: string | null): string | undefined =>
  raw !== null && UUID.test(raw) && parseId(kind, raw).ok ? raw : undefined;

/** Unknown values fall back to defaults; a malformed id is dropped and `change` needs `project`. */
export function parsePageState(params: ParamSource): UsagePageState {
  const projectId = idParam("project", params.get("project"));
  const changeId = projectId === undefined ? undefined : idParam("change", params.get("change"));
  return {
    view: pick(USAGE_VIEWS, params.get("view")) ?? DEFAULTS.view,
    window: pick(USAGE_WINDOWS, params.get("window")) ?? DEFAULTS.window,
    by: pick(BREAKDOWN_DIMENSIONS, params.get("by")) ?? DEFAULTS.by,
    ...(projectId === undefined ? {} : { projectId }),
    ...(changeId === undefined ? {} : { changeId }),
  };
}

/** `?a=b` for the non-default parts of the state; empty when all defaults. */
export function toSearch(state: UsagePageState): string {
  const params = new URLSearchParams();
  if (state.view !== DEFAULTS.view) params.set("view", state.view);
  if (state.window !== DEFAULTS.window) params.set("window", state.window);
  if (state.by !== DEFAULTS.by) params.set("by", state.by);
  if (state.projectId !== undefined) params.set("project", state.projectId);
  if (state.projectId !== undefined && state.changeId !== undefined) {
    params.set("change", state.changeId);
  }
  const search = params.toString();
  return search === "" ? "" : `?${search}`;
}
