import { expect, test } from "bun:test";
import { notificationLink } from "../../../apps/web/src/lib/features/notifications/domain.ts";

test("Link of a request", () => {
  expect(notificationLink("http://127.0.0.1:4310", "p-1", { kind: "request", id: "r-7" })).toBe(
    "http://127.0.0.1:4310/projects/p-1?d=request:r-7",
  );
});
test("without origin the link is relative and ids are encoded", () => {
  expect(notificationLink(undefined, "p 1", { kind: "change", id: "a/b" })).toBe(
    "/projects/p%201?d=change:a%2Fb",
  );
});
