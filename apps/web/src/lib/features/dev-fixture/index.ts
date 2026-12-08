import type { DialogKind } from "#lib/features/dialogs/index.ts";
import FixtureMain from "./components/FixtureMain.svelte";

/** Development-only dialog kind used by the e2e tests; never registered in a production build. */
export const fixtureKind: DialogKind = {
  kind: "fixture",
  groups: [
    { id: "spec", label: "Spec" },
    { id: "work", label: "Work" },
    { id: "origin", label: "Origin" },
  ],
  Main: FixtureMain,
};
