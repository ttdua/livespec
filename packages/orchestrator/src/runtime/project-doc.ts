import { defineDoc } from "@earendil-works/pi-durable";

/**
 * The project a conversation belongs to and the epoch of its pi file, written in the commit that
 * creates it. pi-durable ids are counters that restart with a recreated file, so idempotency keys
 * built from them carry the epoch: a new file never collides with rows an old one left in the app store.
 */
export const ProjectDoc = defineDoc<{ projectId: string; epoch: string }>({
  kind: "livespec.project",
  version: 1,
  scope: "conversation",
  history: "latest",
  fork: "current",
  // An empty `projectId` means the doc was never written: a conversation not made by this
  // runtime (or one the loser of a creation race left); callers skip it, see `reconcile`.
  initial: () => ({ projectId: "", epoch: "" }),
  checkpointWhen: () => true,
});

/** `<epoch>:<conversationId>:<taskId>`: stable across a replay, unique across recreated files. */
export const taskScope = (epoch: string, conversationId: number, taskId: number | string) =>
  `${epoch}:${conversationId}:${taskId}`;
