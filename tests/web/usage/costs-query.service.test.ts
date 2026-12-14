import { expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { costsQuery } from "../../../apps/web/src/lib/features/usage/server/costs-query.service.ts";

const now = new Date("2026-12-14T00:00:00Z");
const arg = { window: "7d", timeZone: "UTC", groupBy: "day" } as const;

test("project and change filters both reach the query", () => {
  const q = costsQuery({ ...arg, projectId: "p1", changeId: "c-of-p2", stackBy: "provider" }, now);
  expect(q.ok && q.value).toMatchObject({
    projectId: idOf("project", "p1"),
    changeId: idOf("change", "c-of-p2"),
    groupBy: "day",
    stackBy: "provider",
    timeZone: "UTC",
    to: now,
  });
});

test("a malformed project or change id is refused", () => {
  expect(costsQuery({ ...arg, projectId: "bad id!" }, now).ok).toBe(false);
  expect(costsQuery({ ...arg, changeId: "bad id!" }, now).ok).toBe(false);
});
