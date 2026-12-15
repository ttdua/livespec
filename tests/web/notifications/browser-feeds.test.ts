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
