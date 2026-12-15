import { expect, test } from "bun:test";
import { parseFeedProjectId } from "../../../apps/web/src/lib/features/notifications/server/feed-project-id.ts";

test("Malformed id is rejected", () => {
  expect(parseFeedProjectId("bad id")).toBeUndefined();
});

test("Valid id is returned", () => {
  expect(parseFeedProjectId("p-1")).toBe("p-1" as never);
});
