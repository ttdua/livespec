import type { ProjectMode } from "@livespec/contracts";

export type EffortParameters = {
  readonly mode: ProjectMode;
  readonly lowMax: number;
  readonly mediumMax: number;
  readonly highMax: number;
  readonly lowerMargin: number;
};
