import { form, getRequestEvent, query } from "$app/server";
import { McpLibraryToken } from "#lib/server/composition/tokens.ts";
import { removeServerFormSchema, serverFormSchema } from "../schemas/server.schema.ts";
import {
  checkServer,
  mcpLibraryView,
  removeServer,
  saveServer,
} from "../server/mcp-library.service.ts";
import { invalidIssues } from "./invalid-issues.ts";

const library = () => getRequestEvent().locals.scope.resolve(McpLibraryToken);

export const getMcpLibrary = query(async () => mcpLibraryView(library()));

/** Re-sets the page query so a server removed in another tab drops out of the list. */
async function refreshed(): Promise<void> {
  getMcpLibrary().set(await mcpLibraryView(library()));
}

/** `saveMcpServer.for(name | "new")`: adds, or updates when `originalName` is sent. */
export const saveMcpServer = form(serverFormSchema, async (data) => {
  const saved = await saveServer(library(), data);
  if (!saved.ok) {
    await refreshed();
    invalidIssues(saved.error);
  }
  await refreshed();
  return { saved: saved.value.name };
});

export const removeMcpServer = form(removeServerFormSchema, async ({ name }) => {
  const removed = await removeServer(library(), name);
  await refreshed();
  if (!removed.ok) invalidIssues(removed.error);
});

/** Checks one server; the page query carries the stored outcome. */
export const checkMcpServer = form(removeServerFormSchema, async ({ name }) => {
  const checked = await checkServer(library(), name);
  await refreshed();
  if (!checked.ok) invalidIssues(checked.error);
});
