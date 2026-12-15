import { err, ok, type Async, type Result } from "@livespec/contracts";
import type { McpLibrary, ServerCheck, ServerDefinition } from "@livespec/mcp-library";
import { mcpServerIssues, type FormIssue } from "../domain/messages.ts";
import type { ServerForm } from "../schemas/server.schema.ts";

const RENAME_MESSAGE = "Renaming a server is not supported; remove it and add a new one.";

/** One call whatever the number of servers. */
export const mcpLibraryView = (library: Pick<McpLibrary, "listServers">) => library.listServers();

export function definitionOf(form: ServerForm): ServerDefinition {
  const name = form.originalName ?? form.name;
  const transport =
    form.transport === "stdio"
      ? ({ kind: "stdio", command: form.command ?? "", args: form.args } as const)
      : ({ kind: "http", url: form.url ?? "", headers: form.headers } as const);
  return { name, transport, variables: form.variables };
}

async function refused<T>(run: Async<T, string>): Promise<Result<T, FormIssue[]>> {
  const result = await run;
  return result.ok ? ok(result.value) : err(mcpServerIssues(result.error));
}

/** Adds the server, or updates it when `originalName` is given; a refusal becomes form issues. */
export function saveServer(
  library: Pick<McpLibrary, "addServer" | "updateServer">,
  form: ServerForm,
): Promise<Result<ServerDefinition, FormIssue[]>> {
  if (form.originalName !== undefined && form.originalName !== form.name) {
    return Promise.resolve(err([{ path: ["name"], message: RENAME_MESSAGE }]));
  }
  const definition = definitionOf(form);
  return refused(
    form.originalName === undefined
      ? library.addServer(definition)
      : library.updateServer(definition),
  );
}

export const removeServer = (
  library: Pick<McpLibrary, "removeServer">,
  name: string,
): Promise<Result<void, FormIssue[]>> =>
  refused(library.removeServer(name).then((r) => (r.ok ? ok(undefined) : r)));

export const checkServer = (
  library: Pick<McpLibrary, "checkServer">,
  name: string,
): Promise<Result<ServerCheck, FormIssue[]>> => refused(library.checkServer(name));
