import { afterEach, expect, test } from "bun:test";
import { err, ok, idOf, type ProjectId } from "@livespec/contracts";
import { runBoardAction } from "../../../apps/web/src/lib/features/board/server/board-actions.ts";
import {
  P1,
  P2,
  create,
  must,
  setupChanges,
  type Harness,
} from "../../../packages/changes/tests/server/test-support.ts";

let h: Harness | undefined;
afterEach(async () => {
  await h?.dispose();
  h = undefined;
});

async function deps() {
  h = await setupChanges();
  const known = new Set<ProjectId>([P1, P2]);
  return {
    projects: {
      get: async (id: ProjectId) =>
        known.has(id)
          ? ok({} as never)
          : err({ code: "project-not-found", message: "no" } as never),
    },
    changes: h.service,
  };
}

const raw = (changeId: string, projectId: string = P1) => ({ projectId, changeId });

test("a malformed project id or change id gives 404", async () => {
  const d = await deps();
  const c = await create(h!, "a");
  for (const input of [raw(c.id, "nope"), raw("nope")]) {
    const r = await runBoardAction(d, input, "start");
    expect(r).toEqual({ ok: false, error: { status: 404, message: expect.any(String) } });
  }
});

test("an unknown project gives 404", async () => {
  const d = await deps();
  const c = await create(h!, "a");
  const r = await runBoardAction(d, raw(c.id, idOf("project", "ghost")), "start");
  expect(r.ok === false && r.error.status).toBe(404);
});

test("Board actions / Change of another project gives 404 and the change stays not started", async () => {
  const d = await deps();
  const c = await create(h!, "a");
  const r = await runBoardAction(d, raw(c.id, P2), "start");
  expect(r.ok === false && r.error.status).toBe(404);
  expect(must(await h!.service.get(c.id)).state.stage).toBe("not-started");
});

test("a change that does not exist gives 404", async () => {
  const d = await deps();
  const r = await runBoardAction(d, raw(idOf("change", "missing")), "start");
  expect(r.ok === false && r.error.status).toBe(404);
});

test("a pause on a not-started change gives 409 with the service message", async () => {
  const d = await deps();
  const c = await create(h!, "a");
  const expected = await h!.service.pause(c.id, "user");
  const r = await runBoardAction(d, raw(c.id), "pause");
  expect(expected.ok).toBe(false);
  expect(r.ok === false && r.error.status).toBe(409);
  if (!expected.ok && !r.ok) expect(r.error.message).toBe(expected.error.message);
});

test("a start of a ready change returns ok(projectId) and starts it as the user", async () => {
  const d = await deps();
  const c = await create(h!, "a");
  const r = await runBoardAction(d, raw(c.id), "start");
  expect(r).toEqual({ ok: true, value: P1 });
  expect(must(await h!.service.get(c.id)).state.stage).toBe("started");
  expect(h!.eventTypes()).toContain("change.started");
});
