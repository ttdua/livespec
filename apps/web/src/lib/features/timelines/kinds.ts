import type { DialogKind } from "#lib/features/dialogs/index.ts";
import ChangeMain from "./components/ChangeMain.svelte";
import SessionMain from "./components/SessionMain.svelte";
import ShapingMain from "./components/ShapingMain.svelte";
import TimelineRelated from "./components/TimelineRelated.svelte";

/** The dialogs that follow a change, Shaping or session live; their body holds the related groups. */
export const timelineKinds: readonly DialogKind[] = [
  { kind: "change", groups: [], Main: ChangeMain, Related: TimelineRelated, live: true },
  { kind: "shaping", groups: [], Main: ShapingMain, Related: TimelineRelated, live: true },
  {
    kind: "session",
    groups: [],
    Main: SessionMain,
    Related: TimelineRelated,
    live: true,
    fill: true,
  },
];
