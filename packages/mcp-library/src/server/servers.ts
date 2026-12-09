import { domainError, err, ok, type Async, type ProjectId } from "@livespec/contracts";
import { validateServer } from "../domain/server-definition.ts";
import type { ServerDefinition } from "../domain/values.ts";
import { inUnit, type McpLibraryDeps } from "./deps.ts";

const notFound = (name: string) =>
  err(domainError("server-not-found", `server ${name} is not in the library`));

export async function addServer(
  deps: McpLibraryDeps,
  input: ServerDefinition,
): Async<ServerDefinition, "invalid-server" | "name-taken"> {
  const checked = validateServer(input);
  if (!checked.ok) return checked;
  const def = checked.value;
  return inUnit(deps, async (repo) => {
    if ((await repo.servers.serverByName(def.name)) !== undefined) {
      return err(domainError("name-taken", `server ${def.name} already exists`));
    }
    await repo.servers.insertServer(def);
    return ok(def);
  });
}

export async function updateServer(
  deps: McpLibraryDeps,
  input: ServerDefinition,
): Async<ServerDefinition, "invalid-server" | "server-not-found"> {
  const checked = validateServer(input);
  if (!checked.ok) return checked;
  const def = checked.value;
  return inUnit(deps, async (repo) => {
    if ((await repo.servers.serverByName(def.name)) === undefined) return notFound(def.name);
    await repo.servers.updateServer(def);
    return ok(def);
  });
}

/** Select-then-delete runs in one unit so the opted-in list matches the delete. */
export async function removeServer(
  deps: McpLibraryDeps,
  name: string,
): Async<{ optedIn: readonly ProjectId[] }, "server-not-found"> {
  return inUnit(deps, async (repo) => {
    if ((await repo.servers.serverByName(name)) === undefined) return notFound(name);
    const optedIn = (await repo.servers.deleteServer(name)) as readonly ProjectId[];
    return ok({ optedIn });
  });
}
