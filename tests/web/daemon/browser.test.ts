import { describe, expect, test } from "bun:test";
import {
  type BrowserChild,
  openBrowser,
  type Spawner,
} from "../../../apps/web/src/lib/server/daemon/browser.ts";

const URL_UNDER_TEST = "http://127.0.0.1:4317/?t=abc";

function fakeChild() {
  const listeners: Record<string, ((arg: unknown) => void)[]> = {};
  let unrefCalls = 0;
  const child: BrowserChild = {
    on(event: string, cb: (arg: never) => void) {
      (listeners[event] ??= []).push(cb as (arg: unknown) => void);
    },
    unref() {
      unrefCalls++;
    },
  } as BrowserChild;
  return {
    child,
    emit(event: "error" | "exit", arg: unknown) {
      for (const cb of listeners[event] ?? []) cb(arg);
    },
    get unrefCalls() {
      return unrefCalls;
    },
  };
}

function fakeSpawner() {
  const calls: { cmd: string; args: string[] }[] = [];
  const children: ReturnType<typeof fakeChild>[] = [];
  const spawn: Spawner = (cmd, args) => {
    calls.push({ cmd, args });
    const fake = fakeChild();
    children.push(fake);
    return fake.child;
  };
  return { spawn, calls, children };
}

function logger() {
  const messages: string[] = [];
  return { log: (m: string) => messages.push(m), messages };
}

describe("openBrowser", () => {
  test("darwin runs open with the url", () => {
    const s = fakeSpawner();
    openBrowser(URL_UNDER_TEST, { platform: "darwin", env: {}, spawn: s.spawn, log: () => {} });
    expect(s.calls).toEqual([{ cmd: "open", args: [URL_UNDER_TEST] }]);
  });

  test("linux runs xdg-open with the url", () => {
    const s = fakeSpawner();
    openBrowser(URL_UNDER_TEST, { platform: "linux", env: {}, spawn: s.spawn, log: () => {} });
    expect(s.calls).toEqual([{ cmd: "xdg-open", args: [URL_UNDER_TEST] }]);
  });

  test("LIVESPEC_BROWSER overrides the platform command", () => {
    const s = fakeSpawner();
    openBrowser(URL_UNDER_TEST, {
      platform: "linux",
      env: { LIVESPEC_BROWSER: "/x/b" },
      spawn: s.spawn,
      log: () => {},
    });
    expect(s.calls).toEqual([{ cmd: "/x/b", args: [URL_UNDER_TEST] }]);
  });

  test("child is unref'd", () => {
    const s = fakeSpawner();
    openBrowser(URL_UNDER_TEST, { platform: "darwin", env: {}, spawn: s.spawn, log: () => {} });
    expect(s.children[0]!.unrefCalls).toBe(1);
  });

  test("error event logs once with the failure and the url", () => {
    const s = fakeSpawner();
    const l = logger();
    openBrowser(URL_UNDER_TEST, { platform: "darwin", env: {}, spawn: s.spawn, log: l.log });
    s.children[0]!.emit("error", new Error("ENOENT"));
    expect(l.messages).toHaveLength(1);
    expect(l.messages[0]).toContain("Could not open the browser");
    expect(l.messages[0]).toContain(URL_UNDER_TEST);
  });

  test("exit with non-zero code logs once", () => {
    const s = fakeSpawner();
    const l = logger();
    openBrowser(URL_UNDER_TEST, { platform: "darwin", env: {}, spawn: s.spawn, log: l.log });
    s.children[0]!.emit("exit", 3);
    expect(l.messages).toHaveLength(1);
    expect(l.messages[0]).toContain("Could not open the browser");
    expect(l.messages[0]).toContain(URL_UNDER_TEST);
  });

  test("exit with 0 does not log", () => {
    const s = fakeSpawner();
    const l = logger();
    openBrowser(URL_UNDER_TEST, { platform: "darwin", env: {}, spawn: s.spawn, log: l.log });
    s.children[0]!.emit("exit", 0);
    expect(l.messages).toEqual([]);
  });

  test("error followed by exit logs only once", () => {
    const s = fakeSpawner();
    const l = logger();
    openBrowser(URL_UNDER_TEST, { platform: "darwin", env: {}, spawn: s.spawn, log: l.log });
    s.children[0]!.emit("error", new Error("ENOENT"));
    s.children[0]!.emit("exit", 1);
    expect(l.messages).toHaveLength(1);
  });

  test("synchronous spawn throw is logged and not rethrown", () => {
    const l = logger();
    const throwing: Spawner = () => {
      throw new Error("EACCES");
    };
    expect(() =>
      openBrowser(URL_UNDER_TEST, { platform: "darwin", env: {}, spawn: throwing, log: l.log }),
    ).not.toThrow();
    expect(l.messages).toHaveLength(1);
    expect(l.messages[0]).toContain("Could not open the browser");
    expect(l.messages[0]).toContain(URL_UNDER_TEST);
  });
});
