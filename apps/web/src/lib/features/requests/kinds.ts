import type { DialogKind } from "#lib/features/dialogs/index.ts";
import RequestMain from "./components/RequestMain.svelte";
import RequestRelated from "./components/RequestRelated.svelte";
import type { RequestKindView } from "./request-views.ts";

/** The dialog of one request, whose id is the request id. */
export const requestKind: DialogKind = {
  kind: "request",
  groups: [],
  Main: RequestMain,
  Related: RequestRelated,
  fill: true,
};

/** The views of the kinds this feature completes: a question's candidates are the frame's options. */
export const requestKindViews: readonly RequestKindView[] = [{ kind: "question" }];
