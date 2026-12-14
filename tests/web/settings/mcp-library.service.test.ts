import { expect, test } from "bun:test";
import { domainError, err, ok } from "@livespec/contracts";
import {
  checkServer,
  mcpLibraryView,
  removeServer,
  saveServer,
} from "../../../apps/web/src/lib/features/settings/server/mcp-library.service.ts";
import type { ServerForm } from "../../../apps/web/src/lib/features/settings/schemas/server.schema.ts";

const form: ServerForm = {
  name: "docs",
  transport: "stdio",
  command: "npx",
  args: [],
  headers: {},
  variables: [],
};

test.each([1, 20])("mcpLibraryView makes one call for %d servers", async (count) => {
  let calls = 0;
  const servers = Array.from({ length: count }, (_, i) => ({
    name: `s${i}`,
    transport: { kind: "stdio" as const, command: "/x", args: [] },
    variables: [],
    check: null,
    optIn: null,
  }));
  const view = await mcpLibraryView({
    listServers: async () => {
      calls++;
      return servers;
    },
  });
  expect(calls).toBe(1);
  expect(view).toHaveLength(count);
});

test("saveServer adds without originalName, updates with it", async () => {
  const added: string[] = [];
  const updated: string[] = [];
  const library = {
    addServer: async (d: { name: string }) => {
      added.push(d.name);
      return ok(d as never);
    },
    updateServer: async (d: { name: string }) => {
      updated.push(d.name);
      return ok(d as never);
    },
  };
  await saveServer(library, form);
  await saveServer(library, { ...form, originalName: "docs", name: "docs" });
  expect(added).toEqual(["docs"]);
  expect(updated).toEqual(["docs"]);
});

test("invalid-server maps details.field to the form path", async () => {
  const refuse = (field: string) =>
    saveServer(
      {
        addServer: async () => err(domainError("invalid-server", "bad", { field })),
        updateServer: async () => err(domainError("invalid-server", "bad")),
      },
      form,
    );
  expect(await refuse("command")).toEqual(err([{ path: ["command"], message: "bad" }]));
  expect(await refuse("headers.Authorization")).toEqual(
    err([{ path: ["headers", "Authorization"], message: "bad" }]),
  );
});

test("name-taken maps to name; server-not-found is form-level", async () => {
  const taken = await saveServer(
    {
      addServer: async () => err(domainError("name-taken", "x")),
      updateServer: async () => err(domainError("invalid-server", "x")),
    },
    form,
  );
  expect(taken).toEqual(
    err([{ path: ["name"], message: "A server with this name already exists." }]),
  );
  const gone = await saveServer(
    {
      addServer: async () => err(domainError("name-taken", "x")),
      updateServer: async () => err(domainError("server-not-found", "x")),
    },
    { ...form, originalName: "docs" },
  );
  expect(gone).toEqual(err([{ path: [], message: "This server no longer exists." }]));
  const removed = await removeServer(
    { removeServer: async () => err(domainError("server-not-found", "x")) },
    "docs",
  );
  expect(removed.ok).toBe(false);
  const checked = await checkServer(
    { checkServer: async () => err(domainError("server-not-found", "x")) },
    "docs",
  );
  expect(checked.ok).toBe(false);
});

test("a rename on update is refused on name and calls nothing", async () => {
  let calls = 0;
  const count = async () => {
    calls++;
    return ok(undefined as never);
  };
  const result = await saveServer(
    { addServer: count, updateServer: count },
    { ...form, originalName: "docs", name: "renamed" },
  );
  expect(result).toEqual(
    err([
      {
        path: ["name"],
        message: "Renaming a server is not supported; remove it and add a new one.",
      },
    ]),
  );
  expect(calls).toBe(0);
});
