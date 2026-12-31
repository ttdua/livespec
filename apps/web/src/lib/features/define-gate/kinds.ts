import type { RequestKindView } from "#lib/features/requests/index.ts";
import DefineGateMain from "./components/DefineGateMain.svelte";

/** The main view of the Define gate. */
export const defineGateViews: readonly RequestKindView[] = [
  { kind: "define-gate", Main: DefineGateMain },
];
