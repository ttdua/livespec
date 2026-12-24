import type { EventBus, Logger, ProjectId } from "@livespec/contracts";
import type { ForgeItemsService, LoadMode } from "@livespec/forge-items";
import type { ReferenceReader } from "@livespec/mcp";
import type { ChatStore } from "@livespec/orchestrator";
import { forgeItemOf, type ForgeItemRef } from "@livespec/references";
import type { ReferenceSearch } from "@livespec/references/server";

/**
 * The reference reader that loads an issue or pull request before it resolves it: `unavailable`
 * when there is no stored copy and the forge cannot be read.
 */
export function itemReaderOf(
  search: Pick<ReferenceSearch, "search" | "resolve">,
  forgeItems: Pick<ForgeItemsService, "load">,
): ReferenceReader {
  return {
    search: (projectId, query, options) => search.search(projectId, query, options),
    async resolve(projectId, ref) {
      const item = forgeItemOf(ref);
      if (item !== undefined) {
        const [answer] = await forgeItems.load(projectId, [item], "if-old");
        if (answer?.status === "unread") {
          return { status: "unavailable", referencedVersion: ref.version };
        }
      }
      return search.resolve(projectId, ref);
    },
  };
}

/** Forced reads nobody waits for. */
export type ForgeItemTriggers = Readonly<{
  readonly stopped: boolean;
  /** Has the read running when it returns; a failure is logged. Does nothing once stopped. */
  read(
    projectId: ProjectId,
    items: readonly ForgeItemRef[],
    mode: Exclude<LoadMode, "if-old">,
  ): void;
  stop(): void;
}>;

export function forgeItemTriggersOf(
  forgeItems: Pick<ForgeItemsService, "load">,
  logger: Logger,
): ForgeItemTriggers {
  let stopped = false;
  return {
    get stopped() {
      return stopped;
    },
    read(projectId, items, mode) {
      if (stopped || items.length === 0) return;
      forgeItems.load(projectId, items, mode).catch((error: unknown) => {
        const errorName = error instanceof Error ? error.name : typeof error;
        logger.warn("forge items load failed", { projectId, errorName });
      });
    },
    stop() {
      stopped = true;
    },
  };
}

type TriggerDeps = Readonly<{
  chat: Pick<ChatStore, "get">;
  triggers: ForgeItemTriggers;
}>;

/** The issues and pull requests a user message references; none once the triggers stopped. */
async function referencedItems(
  { chat, triggers }: TriggerDeps,
  projectId: ProjectId,
  messageId: string,
): Promise<readonly ForgeItemRef[]> {
  if (triggers.stopped) return [];
  const message = await chat.get(projectId, messageId).catch((error: unknown) => {
    if (triggers.stopped) return undefined;
    throw error;
  });
  return (message?.references ?? []).flatMap((ref) => forgeItemOf(ref) ?? []);
}

/**
 * Forces a read of the items of every user message and of the pull request whose checks changed.
 * The publisher waits until the read is running, never for the forge. Returns the unsubscribe
 * function.
 */
export function subscribeForgeItemTriggers(bus: EventBus, deps: TriggerDeps): () => void {
  const offMessage = bus.subscribe("chat.message-posted", async (event) => {
    if (event.payload.author !== "user") return;
    const items = await referencedItems(deps, event.projectId, event.payload.messageId);
    deps.triggers.read(event.projectId, items, "now");
  });
  const offChecks = bus.subscribe("pull-request.checks-changed", (event) => {
    const { number } = event.payload;
    deps.triggers.read(event.projectId, [{ kind: "pull-request", number }], "now");
  });
  return () => {
    offMessage();
    offChecks();
  };
}
