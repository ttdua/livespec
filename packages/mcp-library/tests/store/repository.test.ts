import { afterEach, beforeEach, expect, test } from "bun:test";
import type { OutboxTables } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import { sql } from "kysely";
import type { ServerCheck, ServerDefinition } from "../../src/domain/values.ts";
import { mcpLibraryMigrations } from "../../src/store/migrations.ts";
import { mcpLibraryRepository, type McpLibraryRepository } from "../../src/store/repository.ts";
import type { McpLibraryTables } from "../../src/store/schema.ts";

type Store = Awaited<ReturnType<typeof createTestStore<OutboxTables & McpLibraryTables>>>;
let store: Store;
let repo: McpLibraryRepository;

beforeEach(async () => {
  store = await createTestStore<OutboxTables & McpLibraryTables>({
    modules: [mcpLibraryMigrations],
  });
  repo = mcpLibraryRepository(store.db);
});
afterEach(() => store.dispose());

const def = (name: string, url = "https://x/${TOKEN}"): ServerDefinition => ({
  name,
  transport: { kind: "http", url, headers: { Authorization: "Bearer ${TOKEN}" } },
  variables: ["TOKEN"],
});
const check: ServerCheck = {
  outcome: "ok",
  message: "ok",
  missing: [],
  variables: [{ name: "TOKEN", resolution: "keychain" }],
  tools: [{ name: "t", description: "d" }],
  checkedAt: "2026-12-15T00:00:00.000Z",
};
const open = { roles: null, phaseKinds: null };

test("a server and its check round-trip", async () => {
  await repo.servers.insertServer(def("a"));
  expect(await repo.servers.serverByName("a")).toEqual({ ...def("a"), check: null });
  await repo.servers.saveCheck("a", check);
  expect((await repo.servers.serverByName("a"))?.check).toEqual(check);
  expect((await repo.servers.servers()).map((s) => s.name)).toEqual(["a"]);
  expect(await repo.servers.serverByName("zz")).toBeUndefined();
});

test("Update keeps opt-ins and clears the check", async () => {
  await repo.servers.insertServer(def("a"));
  await repo.servers.saveCheck("a", check);
  await repo.optIns.upsertOptIn("p1", "a", { roles: ["main"], phaseKinds: null });
  await repo.servers.updateServer(def("a", "https://y"));
  const s = await repo.servers.serverByName("a");
  expect(s?.check).toBeNull();
  expect(s?.transport).toMatchObject({ url: "https://y" });
  expect(await repo.optIns.optInsFor("p1")).toEqual([
    { serverName: "a", roles: ["main"], phaseKinds: null },
  ]);
});

test("deleteServer returns the opted-in projects and removes their opt-ins", async () => {
  await repo.servers.insertServer(def("a"));
  await repo.optIns.upsertOptIn("p2", "a", open);
  await repo.optIns.upsertOptIn("p1", "a", open);
  expect(await repo.servers.deleteServer("a")).toEqual(["p1", "p2"]);
  expect(await repo.optIns.optInsFor("p1")).toEqual([]);
  expect(await repo.optIns.optInsFor("p2")).toEqual([]);
  expect(await repo.servers.serverByName("a")).toBeUndefined();
});

test("upsertOptIn replaces limits and deleteOptIn removes", async () => {
  await repo.servers.insertServer(def("a"));
  await repo.optIns.upsertOptIn("p1", "a", open);
  await repo.optIns.upsertOptIn("p1", "a", { roles: null, phaseKinds: ["review"] });
  expect((await repo.optIns.optInsFor("p1"))[0]?.phaseKinds).toEqual(["review"]);
  await repo.optIns.deleteOptIn("p1", "a");
  expect(await repo.optIns.optInsFor("p1")).toEqual([]);
});

test("saveReport replaces the earlier report", async () => {
  await repo.reports.saveReport("ag", "t1", {
    servers: [{ name: "s", tools: ["x"] }],
    tools: ["x"],
  });
  await repo.reports.saveReport("ag", "t2", { servers: [], tools: ["y"] });
  expect(await repo.reports.report("ag")).toEqual({
    reportedAt: "t2",
    report: { servers: [], tools: ["y"] },
  });
  expect(await repo.reports.report("other")).toBeUndefined();
});

test("addDenial twice keeps one row and role null is stored as *", async () => {
  const d = { role: null, kind: "tool" as const, name: "bash" };
  await repo.denials.addDenial("p1", d);
  await repo.denials.addDenial("p1", d);
  const rows = await sql<{ role: string }>`select role from runtime_tool_denials`.execute(store.db);
  expect(rows.rows).toEqual([{ role: "*" }]);
  expect(await repo.denials.denials("p1")).toEqual([d]);
  await repo.denials.removeDenial("p1", d);
  expect(await repo.denials.denials("p1")).toEqual([]);
});

test("a corrupt JSON column throws naming the table and key", async () => {
  await repo.servers.insertServer(def("a"));
  await sql`update mcp_servers set variables = '{' where name = 'a'`.execute(store.db);
  await expect(repo.servers.serverByName("a")).rejects.toThrow(/mcp_servers a variables/);
});

test("a check outcome without checked_at throws naming the column", async () => {
  await repo.servers.insertServer(def("a"));
  await repo.servers.saveCheck("a", check);
  await sql`update mcp_servers set checked_at = null where name = 'a'`.execute(store.db);
  await expect(repo.servers.serverByName("a")).rejects.toThrow(/mcp_servers a checked_at/);
});

test("an unknown check outcome throws naming the column", async () => {
  await repo.servers.insertServer(def("a"));
  await repo.servers.saveCheck("a", check);
  await sql`update mcp_servers set check_outcome = 'bogus' where name = 'a'`.execute(store.db);
  await expect(repo.servers.serverByName("a")).rejects.toThrow(/check_outcome/);
});

test("a denial row with an unknown role or kind throws", async () => {
  const insert = (role: string, kind: string) =>
    sql`insert into runtime_tool_denials (project_id, role, kind, name) values ('p1', ${role}, ${kind}, 'x')`.execute(
      store.db,
    );
  await insert("designer", "tool");
  await expect(repo.denials.denials("p1")).rejects.toThrow(/role/);
  await sql`delete from runtime_tool_denials`.execute(store.db);
  await insert("*", "bogus");
  await expect(repo.denials.denials("p1")).rejects.toThrow(/kind/);
});

test("an opt-in with an unknown role or phase kind throws naming the record", async () => {
  await repo.servers.insertServer(def("a"));
  await sql`insert into project_mcp_servers (project_id, server_name, roles, phase_kinds) values ('p1', 'a', '["designer"]', null)`.execute(
    store.db,
  );
  await expect(repo.optIns.optInsFor("p1")).rejects.toThrow(/project_mcp_servers p1\/a roles/);
  await sql`update project_mcp_servers set roles = null, phase_kinds = '["bogus"]'`.execute(
    store.db,
  );
  await expect(repo.optIns.optInsFor("p1")).rejects.toThrow(
    /project_mcp_servers p1\/a phase_kinds/,
  );
});

test("Check stored before resolutions were recorded", async () => {
  await repo.servers.insertServer(def("a"));
  await repo.servers.saveCheck("a", check);
  await sql`update mcp_servers set check_variables = null where name = 'a'`.execute(store.db);
  expect((await repo.servers.serverByName("a"))?.check?.variables).toEqual([]);
});
