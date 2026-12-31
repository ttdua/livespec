import type { RequestKindView } from "#lib/features/requests/index.ts";
import ShapingReviewMain from "./components/ShapingReviewMain.svelte";

/** The main view of the Shaping review, whose briefing would repeat the brief. */
export const shapingReviewViews: readonly RequestKindView[] = [
  { kind: "shaping-review", Main: ShapingReviewMain, showsBriefing: true },
];
