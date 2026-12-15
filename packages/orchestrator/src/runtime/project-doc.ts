import { defineDoc } from "@earendil-works/pi-durable";

/** The project a conversation belongs to, written in the commit that creates it. */
export const ProjectDoc = defineDoc<{ projectId: string }>({
  kind: "livespec.project",
  version: 1,
  scope: "conversation",
  history: "latest",
  fork: "current",
  initial: () => ({ projectId: "" }),
  checkpointWhen: () => true,
});
