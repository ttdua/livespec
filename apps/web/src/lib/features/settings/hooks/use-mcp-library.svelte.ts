import {
  checkMcpServer,
  getMcpLibrary,
  removeMcpServer,
  saveMcpServer,
} from "../remote/mcp.remote.ts";

export type ServerSaveForm = ReturnType<typeof saveMcpServer.for>;
export type ServerRemoveForm = ReturnType<typeof removeMcpServer.for>;
export type ServerCheckForm = ReturnType<typeof checkMcpServer.for>;

/** Key of the add form; an edit form is keyed `edit:<name>` so a server named `new` cannot share it. */
const ADD_KEY = "new";

export interface McpLibraryHook {
  readonly servers: ReturnType<typeof getMcpLibrary>;
  readonly add: ServerSaveForm;
  edit(name: string): ServerSaveForm;
  remove(name: string): ServerRemoveForm;
  check(name: string): ServerCheckForm;
}

export function useMcpLibrary(): McpLibraryHook {
  return {
    get servers() {
      return getMcpLibrary();
    },
    get add() {
      return saveMcpServer.for(ADD_KEY);
    },
    edit: (name) => saveMcpServer.for(`edit:${name}`),
    remove: (name) => removeMcpServer.for(name),
    check: (name) => checkMcpServer.for(name),
  };
}
