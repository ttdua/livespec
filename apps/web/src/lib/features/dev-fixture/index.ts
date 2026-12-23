import type { DialogKind } from "#lib/features/dialogs/index.ts";
import FixtureLiveMain from "./components/FixtureLiveMain.svelte";
import FixtureMain from "./components/FixtureMain.svelte";
import FixtureRelated from "./components/FixtureRelated.svelte";
import FixtureRelatedMain from "./components/FixtureRelatedMain.svelte";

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

/** Development-only kind with its own `Related` panel; used by the dialog shell e2e checks. */
export const fixtureRelatedKind: DialogKind = {
  kind: "fixture-related",
  groups: [{ id: "work", label: "Work" }],
  Main: FixtureRelatedMain,
  Related: FixtureRelated,
};

/** Development-only kind that follows live data. */
export const fixtureLiveKind: DialogKind = {
  kind: "fixture-live",
  groups: [{ id: "work", label: "Work" }],
  Main: FixtureLiveMain,
  live: true,
};
