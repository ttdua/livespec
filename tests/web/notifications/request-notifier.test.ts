import { expect, test } from "bun:test";
import { createBrowserFeeds } from "../../../apps/web/src/lib/features/notifications/server/browser-feeds.ts";
import type { DesktopNotification } from "../../../apps/web/src/lib/features/notifications/server/ports.ts";
import { requestNotifier } from "../../../apps/web/src/lib/features/notifications/server/request-notifier.ts";
import { FakeWaiting, capturingLogger, p, row } from "./support.ts";

function setup() {
  const waiting = new FakeWaiting();
  const sent: DesktopNotification[] = [];
  const notifier = requestNotifier({
    waiting,
    feeds: createBrowserFeeds(),
    notifier: { notify: (n) => sent.push(n) },
    origin: { get: () => "http://o" },
    logger: capturingLogger([]),
  });
  return { waiting, sent, notifier };
}

test("a project without a seed starts empty, so its first request notifies", async () => {
  const t = setup();
  t.waiting.set(p, row("r1"));
  await t.notifier.notifyNew(p, "e1", "r1");
  expect(t.sent.map((n) => n.id)).toEqual(["r1"]);
});

test("seed marks waiting rows as seen without notifying", async () => {
  const t = setup();
  t.waiting.set(p, row("r1"));
  await t.notifier.seed(p);
  await t.notifier.notifyNew(p, "e1", "r1");
  expect(t.sent).toEqual([]);
});

test("track updates seen without notifying; a read failure is logged, not thrown", async () => {
  const t = setup();
  t.waiting.set(p, row("r1"));
  await t.notifier.track(p, "e1");
  await t.notifier.notifyNew(p, "e2", "r1");
  expect(t.sent).toEqual([]);
  t.waiting.list = async () => {
    throw new Error("boom");
  };
  await t.notifier.notifyNew(p, "e3", "r1");
});

test("after a failed seed, back-to-back opens each notify once and older rows stay quiet", async () => {
  const t = setup();
  t.waiting.set(p, row("old"));
  const list = t.waiting.list.bind(t.waiting);
  t.waiting.list = async () => {
    throw new Error("boom");
  };
  await t.notifier.seed(p);
  t.waiting.list = list;
  t.waiting.set(p, row("old"), row("A"), row("B"));
  await Promise.all([t.notifier.notifyNew(p, "e1", "A"), t.notifier.notifyNew(p, "e2", "B")]);
  expect(t.sent.map((n) => n.id)).toEqual(["A", "B"]);
  await t.notifier.notifyNew(p, "e3", "A");
  expect(t.sent.map((n) => n.id)).toEqual(["A", "B"]);
});
