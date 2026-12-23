import { afterEach, expect, test } from "bun:test";
import { createTestStore } from "@livespec/store/testing";
import { sqliteIssueLabelStore } from "../../src/store/issue-labels.ts";
import { orchestratorMigrations } from "../../src/store/migrations.ts";
import type { OrchestratorDb } from "../../src/store/schema.ts";
import { P1, P2 } from "../testing/testbed.ts";

let store: Awaited<ReturnType<typeof createTestStore<OrchestratorDb>>>;
afterEach(() => store.dispose());

const setup = async () => {
  store = await createTestStore<OrchestratorDb>({ modules: [orchestratorMigrations] });
  return sqliteIssueLabelStore(store.db);
};
const key = { projectId: P1, issue: 12, label: "livespec:per-ip-cap" };

test("adding twice keeps one row, removing deletes it", async () => {
  const labels = await setup();
  expect(await labels.has(key)).toBe(false);
  await labels.add(key);
  await labels.add(key);
  expect(await labels.has(key)).toBe(true);
  const rows = await store.db.selectFrom("orchestrator_issue_labels").selectAll().execute();
  expect(rows).toEqual([{ project_id: P1, issue: 12, label: "livespec:per-ip-cap" }]);
  await labels.remove(key);
  expect(await labels.has(key)).toBe(false);
});

test("a row is of one project, issue and label", async () => {
  const labels = await setup();
  await labels.add(key);
  for (const other of [
    { ...key, projectId: P2 },
    { ...key, issue: 13 },
    { ...key, label: "livespec:other" },
  ]) {
    expect(await labels.has(other)).toBe(false);
    await labels.remove(other);
  }
  expect(await labels.has(key)).toBe(true);
});
