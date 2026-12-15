import { beforeEach, describe, expect, test } from "bun:test";
import type { DomainEvent } from "@livespec/contracts";
import { InMemoryEventBus } from "@livespec/contracts/fakes";
import { createBrowserFeeds } from "../../../apps/web/src/lib/features/notifications/server/browser-feeds.ts";
import { startDesktopNotifications } from "../../../apps/web/src/lib/features/notifications/server/desktop-notifications.ts";
import type { DesktopNotification } from "../../../apps/web/src/lib/features/notifications/server/ports.ts";
import { InMemorySystemProblems } from "../../../apps/web/src/lib/features/notifications/server/system-problems.ts";
import {
  FakeWaiting,
  unrelatedEvents,
  capturingLogger,
  p,
  q,
  requestEvent,
  row,
  tick,
  type LogLine,
} from "./support.ts";

let bus: InMemoryEventBus;
let waiting: FakeWaiting;
let feeds: ReturnType<typeof createBrowserFeeds>;
let problems: InMemorySystemProblems;
let sent: DesktopNotification[];
let lines: LogLine[];
let origin: string | undefined;

beforeEach(() => {
  bus = new InMemoryEventBus();
  waiting = new FakeWaiting();
  feeds = createBrowserFeeds();
  problems = new InMemorySystemProblems();
  sent = [];
  lines = [];
  origin = "http://o";
});

const start = (projectIds = [p]) =>
  startDesktopNotifications({
    bus,
    waiting,
    projects: { list: async () => projectIds.map((id) => ({ id })) },
    feeds,
    problems,
    notifier: { notify: (n) => sent.push(n) },
    origin: { get: () => origin },
    logger: capturingLogger(lines),
  });

async function open(projectId = p, ...rows: ReturnType<typeof row>[]): Promise<void> {
  const current = waiting.rows.get(projectId) ?? [];
  waiting.set(projectId, ...current, ...rows);
  const last = rows[rows.length - 1];
  await bus.publish([requestEvent("request.opened", projectId, last?.id ?? "x")]);
  await tick();
}

describe("requests", () => {
  test("Opened question notifies", async () => {
    await start();
    await open(p, row("r1"));
    await open(p, row("r2"));
    expect(sent.map((n) => [n.title, n.body, n.url])).toEqual([
      ["ask r1", "why r1", "http://o/projects/p?d=request:r1"],
      ["ask r2", "why r2", "http://o/projects/p?d=request:r2"],
    ]);
  });
  test("Revision after requested changes notifies again", async () => {
    await start();
    await open(p, row("r1"));
    waiting.set(p);
    await bus.publish([requestEvent("request.changes-requested", p, "r1")]);
    await tick();
    waiting.set(p, row("r1", 2));
    await bus.publish([requestEvent("request.revised", p, "r1")]);
    await tick();
    expect(sent).toHaveLength(2);
  });
  test("Edit of a waiting request does not notify again", async () => {
    await start();
    await open(p, row("r1"));
    await bus.publish([requestEvent("request.revised", p, "r1")]);
    await tick();
    expect(sent).toHaveLength(1);
  });
  test("Edit after a restart does not notify", async () => {
    waiting.set(p, row("r1"));
    await start();
    await bus.publish([requestEvent("request.revised", p, "r1")]);
    await tick();
    expect(sent).toHaveLength(0);
  });
  test("Finished work and passing CI never notify", async () => {
    await start();
    waiting.set(p, row("extra"));
    for (const e of unrelatedEvents(p)) await bus.publish([e]);
    await tick();
    expect(sent).toHaveLength(0);
    expect(waiting.reads).toBe(1);
    await bus.publish([requestEvent("request.answered", p, "extra")]);
    await bus.publish([requestEvent("request.withdrawn", p, "extra")]);
    await tick();
    expect(sent).toHaveLength(0);
  });
  test("Requests waiting at start are not replayed", async () => {
    waiting.set(p, row("r1"), row("r2"));
    await start();
    await open(p, row("r3"));
    expect(sent.map((n) => n.id)).toEqual(["r3"]);
  });
  test("Back-to-back requests both notify", async () => {
    await start();
    waiting.delay = true;
    waiting.set(p, row("r1"));
    const first = bus.publish([requestEvent("request.opened", p, "r1")]);
    waiting.set(p, row("r1"), row("r2"));
    const second = bus.publish([requestEvent("request.opened", p, "r2")]);
    await Promise.all([first, second]);
    await tick();
    expect(sent.map((n) => n.id)).toEqual(["r1", "r2"]);
  });
  test("Failed seed re-seeds on the next trigger without replaying", async () => {
    waiting.set(p, row("old"));
    let failing = true;
    const list = waiting.list.bind(waiting);
    waiting.list = async (id) => {
      if (failing) throw new Error("boom");
      return list(id);
    };
    await start();
    expect(lines.filter((l) => l.level === "warn")).toHaveLength(1);
    failing = false;
    waiting.set(p, row("old"), row("new"));
    await bus.publish([requestEvent("request.opened", p, "new")]);
    await tick();
    expect(sent.map((n) => n.id)).toEqual(["new"]);
  });
  test("Open tab takes over", async () => {
    await start();
    feeds.add(p);
    await open(p, row("r1"));
    expect(sent).toHaveLength(0);
  });
  test("Closed tab hands back to the desktop", async () => {
    await start();
    const release = feeds.add(p);
    await open(p, row("a"));
    release();
    await open(p, row("b"));
    expect(sent.map((n) => n.id)).toEqual(["b"]);
  });
  test("No origin yet", async () => {
    origin = undefined;
    await start();
    await open(p, row("r1"));
    expect(sent).toHaveLength(0);
    expect(lines.filter((l) => l.level === "debug")).toHaveLength(1);
    origin = "http://o";
    await bus.publish([requestEvent("request.revised", p, "r1")]);
    await tick();
    expect(sent).toHaveLength(0);
  });
  test("Removed project forgets its state", async () => {
    await start();
    await open(p, row("r1"));
    waiting.set(p);
    await bus.publish([
      {
        ...requestEvent("request.withdrawn", p, "r1"),
        type: "project.removed",
        payload: { repo: { host: "h", owner: "o", name: "n" } },
      } as unknown as DomainEvent,
    ]);
    await tick();
    await open(p, row("r1"));
    expect(sent).toHaveLength(2);
  });
  test("stop() ends notifications", async () => {
    const svc = await start();
    svc.stop();
    await open(p, row("r1"));
    problems.raise({
      projectId: p,
      key: "k",
      title: "t",
      detail: "d",
      target: { kind: "change", id: "c" },
    });
    expect(sent).toHaveLength(0);
  });
  test("stop() drops jobs queued before it", async () => {
    const svc = await start();
    waiting.delay = true;
    waiting.set(p, row("r1"));
    const pending = bus.publish([requestEvent("request.opened", p, "r1")]);
    for (let i = 0; i < 20 && waiting.reads < 2; i++) await Promise.resolve();
    expect(waiting.reads).toBe(2);
    svc.stop();
    await pending;
    await tick();
    expect(sent).toHaveLength(0);
  });
});

describe("system problems", () => {
  const target = { kind: "change", id: "c1" };
  const raise = (projectId = p, key = "worktree-dirty:c1") =>
    problems.raise({ projectId, key, title: "Dirty", detail: "worktree dirty", target });
  test("Raised problem notifies once", async () => {
    await start();
    raise();
    raise();
    expect(sent).toHaveLength(1);
    expect(sent[0]?.title).toBe("Dirty");
    expect(sent[0]?.body).toBe("worktree dirty");
    expect(sent[0]?.url).toBe("http://o/projects/p?d=change:c1");
  });
  test("Cleared problem can notify again", async () => {
    await start();
    raise();
    problems.clear(p, "worktree-dirty:c1");
    raise();
    expect(sent).toHaveLength(2);
  });
  test("Same key in two projects", async () => {
    await start();
    raise(p, "tool-missing:git");
    raise(q, "tool-missing:git");
    expect(sent).toHaveLength(2);
  });
  test("Problems notify despite an open tab", async () => {
    await start();
    feeds.add(p);
    raise();
    expect(sent).toHaveLength(1);
  });
});
