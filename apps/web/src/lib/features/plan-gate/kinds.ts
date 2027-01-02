import type { RequestKindView } from "#lib/features/requests/index.ts";
import PlanGateMain from "./components/PlanGateMain.svelte";

/** The main view of the Plan gate. */
export const planGateViews: readonly RequestKindView[] = [
  { kind: "plan-gate", Main: PlanGateMain },
];
