import { parseId, type EventBus } from "@livespec/contracts";
import type { ProjectService } from "@livespec/projects";
import { watchEvents } from "#lib/server/live/watch-events.ts";
import type { DialogItemSource } from "#lib/features/dialogs/server/item-source.ts";

export const CHAT_KIND = "chat";
export const CHAT_TITLE = "Chat";
/**
 * Constant, so a new message never shows "Content changed" on the dialog: the conversation
 * refreshes through its own live query, not through the dialog item.
 */
export const CHAT_VERSION = "chat";

/**
 * The chat dialog of a project: the item is the project; `null` when the id is no project.
 * `watch` signals only when the project is removed, so the frame shows "Content changed" and
 * Reload gives "Not found".
 */
export function createChatItemSource(
  projects: Pick<ProjectService, "get">,
  bus: EventBus,
): DialogItemSource {
  return {
    kind: CHAT_KIND,
    async load(id) {
      const projectId = parseId("project", id);
      if (!projectId.ok || !(await projects.get(projectId.value)).ok) return null;
      return {
        ref: { kind: CHAT_KIND, id },
        title: CHAT_TITLE,
        version: CHAT_VERSION,
        related: {},
        body: null,
      };
    },
    watch: (id, onChange) =>
      watchEvents(bus, ["project.removed"], (e) => e.projectId === id)(onChange),
  };
}
