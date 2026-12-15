import { expect, test } from "bun:test";
import type { DesktopNotification } from "../../../apps/web/src/lib/features/notifications/server/ports.ts";
import { problemNotifier } from "../../../apps/web/src/lib/features/notifications/server/problem-notifier.ts";
import { capturingLogger, p } from "./support.ts";

const e = (type: "raised" | "cleared") => ({
  type,
  projectId: p,
  key: "k",
  title: "t",
  detail: "d",
  target: { kind: "change", id: "c1" },
});

test("raised once until cleared; skipped without origin still counts as raised", () => {
  const sent: DesktopNotification[] = [];
  let origin: string | undefined;
  const handle = problemNotifier({
    notifier: { notify: (n) => sent.push(n) },
    origin: { get: () => origin },
    logger: capturingLogger([]),
  });
  handle(e("raised"));
  origin = "http://o";
  handle(e("raised"));
  expect(sent).toEqual([]);
  handle(e("cleared"));
  handle(e("raised"));
  expect(sent.map((n) => n.url)).toEqual(["http://o/projects/p?d=change:c1"]);
});
