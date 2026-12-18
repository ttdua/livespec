import type { DialogKind } from "#lib/features/dialogs/index.ts";
import ChatMain from "./components/ChatMain.svelte";
import ChatRelated from "./components/ChatRelated.svelte";

/** The project chat: `chat:<projectId>`; its related panel replaces the generic groups. */
export const chatKind: DialogKind = {
  kind: "chat",
  groups: [],
  Main: ChatMain,
  Related: ChatRelated,
  fill: true,
};
