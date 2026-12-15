import { afterEach, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { createTestStore } from "@livespec/store/testing";
import type { AppDatabase } from "../../../apps/web/src/lib/server/composition/tokens.ts";
import { clearProjectUsage } from "../../../apps/web/src/lib/features/dev-fixture/server/usage-cleanup.ts";
import { MODULES } from "../support/app-modules.ts";

const disposers: Array<() => Promise<void>> = [];
afterEach(async () => {
  for (const d of disposers.splice(0)) await d();
});

const request = (id: string, project: string) => ({
  request_id: id,
  opened_event_id: `e-${id}`,
  project_id: project,
  change_id: null,
  kind: "question",
  opened_at: 0,
  answered_at: null,
});

test("clearProjectUsage also deletes the request facts of the projects", async () => {
  const store = await createTestStore<AppDatabase>({ modules: MODULES });
  disposers.push(() => store.dispose());
  await store.db
    .insertInto("usage_requests")
    .values([request("r-1", "p-1"), request("r-2", "p-2")])
    .execute();
  await clearProjectUsage(store.db, [idOf("project", "p-1")]);
  const left = await store.db.selectFrom("usage_requests").select("request_id").execute();
  expect(left.map((r) => r.request_id)).toEqual(["r-2"]);
});
