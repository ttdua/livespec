import { expect, test } from "bun:test";
import { createBrowserFeeds } from "../../../apps/web/src/lib/features/notifications/server/browser-feeds.ts";
import { p, q } from "./support.ts";

test("active while any feed is open; release is idempotent", () => {
  const feeds = createBrowserFeeds();
  const a = feeds.add(p);
  const b = feeds.add(p);
  expect(feeds.active(p)).toBe(true);
  expect(feeds.active(q)).toBe(false);
  a();
  a();
  expect(feeds.active(p)).toBe(true);
  b();
  expect(feeds.active(p)).toBe(false);
});

test("release(leaseId) hands back at once and stays idempotent with the returned release", () => {
  const feeds = createBrowserFeeds();
  const off = feeds.add(p, "l1");
  expect(feeds.active(p)).toBe(true);
  feeds.release("l1");
  expect(feeds.active(p)).toBe(false);
  feeds.release("l1");
  off();
  expect(feeds.active(p)).toBe(false);
});

test("two leases: releasing one keeps the project active", () => {
  const feeds = createBrowserFeeds();
  feeds.add(p, "l1");
  feeds.add(p, "l2");
  feeds.release("l1");
  expect(feeds.active(p)).toBe(true);
  feeds.release("l2");
  expect(feeds.active(p)).toBe(false);
});

test("releasing an unknown lease is a no-op", () => {
  const feeds = createBrowserFeeds();
  feeds.add(p);
  feeds.release("nope");
  expect(feeds.active(p)).toBe(true);
});
