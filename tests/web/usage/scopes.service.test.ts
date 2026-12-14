import { expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { usageScopes } from "../../../apps/web/src/lib/features/usage/server/scopes.service.ts";

const projects = {
  list: async () => [
    { id: idOf("project", "p1"), repo: { owner: "acme", name: "demo" } },
    { id: idOf("project", "p2"), repo: { owner: "acme", name: "other" } },
  ],
};
const asked: string[] = [];
const changes = {
  listChanges: async (id: string) => {
    asked.push(id);
    return [{ id: idOf("change", "c1"), name: "First" }];
  },
};

test("projects are owner/name; no changes without a project", async () => {
  const scopes = await usageScopes(projects as never, changes as never);
  expect(scopes).toEqual({
    projects: [
      { id: "p1", name: "acme/demo" },
      { id: "p2", name: "acme/other" },
    ],
    changes: [],
  });
  expect(asked).toEqual([]);
});

test("changes appear for a valid project id only", async () => {
  expect((await usageScopes(projects as never, changes as never, "p1")).changes).toEqual([
    { id: "c1", name: "First" },
  ]);
  expect((await usageScopes(projects as never, changes as never, "bad id!")).changes).toEqual([]);
});
