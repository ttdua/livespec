import { defined } from "../support/helpers.ts";
import { describe, expect, test } from "bun:test";
import {
  type BrowserChild,
  openBrowser,
  type Spawner,
} from "../../../apps/web/src/lib/server/daemon/browser.ts";

const URL_UNDER_TEST = "http://127.0.0.1:4317/";

class FakeChild implements BrowserChild {
  unrefCalls = 0;
  readonly #errors: ((error: Error) => void)[] = [];
  readonly #exits: ((code: number | null) => void)[] = [];
  on(event: "error", cb: (error: Error) => void): void;
  on(event: "exit", cb: (code: number | null) => void): void;
  on(
    event: "error" | "exit",
    cb: ((error: Error) => void) & ((code: number | null) => void),
  ): void {
    if (event === "error") this.#errors.push(cb);
    else this.#exits.push(cb);
  }
  unref(): void {
    this.unrefCalls++;
  }
  emitError(error: Error): void {
    for (const cb of this.#errors) cb(error);
  }
  emitExit(code: number | null): void {
    for (const cb of this.#exits) cb(code);
  }
}

function fakeSpawner() {
  const calls: { cmd: string; args: string[] }[] = [];
  const children: FakeChild[] = [];
  const spawn: Spawner = (cmd, args) => {
    calls.push({ cmd, args });
    const fake = new FakeChild();
    children.push(fake);
    return fake;
  };
  return { spawn, calls, children };
}

function logger() {
  const messages: string[] = [];
  return { log: (m: string) => messages.push(m), messages };
}

describe("openBrowser", () => {
  test.each(["open", "xdg-open", "/custom/browser"])("spawns %s with the url", (command) => {
    const s = fakeSpawner();
    openBrowser(URL_UNDER_TEST, { command, spawn: s.spawn, log: () => {} });
    expect(s.calls).toEqual([{ cmd: command, args: [URL_UNDER_TEST] }]);
  });

  test("child is unref'd", () => {
    const s = fakeSpawner();
    openBrowser(URL_UNDER_TEST, { command: "open", spawn: s.spawn, log: () => {} });
    expect(defined(s.children[0]).unrefCalls).toBe(1);
  });

  test("error event logs once with the failure and the url", () => {
    const s = fakeSpawner();
    const l = logger();
    openBrowser(URL_UNDER_TEST, { command: "open", spawn: s.spawn, log: l.log });
    defined(s.children[0]).emitError(new Error("ENOENT"));
    expect(l.messages).toHaveLength(1);
    expect(l.messages[0]).toContain("Could not open the browser");
    expect(l.messages[0]).toContain(URL_UNDER_TEST);
  });

  test("exit with non-zero code logs once", () => {
    const s = fakeSpawner();
    const l = logger();
    openBrowser(URL_UNDER_TEST, { command: "open", spawn: s.spawn, log: l.log });
    defined(s.children[0]).emitExit(3);
    expect(l.messages).toHaveLength(1);
    expect(l.messages[0]).toContain("Could not open the browser");
    expect(l.messages[0]).toContain(URL_UNDER_TEST);
  });

  test("exit with 0 does not log", () => {
    const s = fakeSpawner();
    const l = logger();
    openBrowser(URL_UNDER_TEST, { command: "open", spawn: s.spawn, log: l.log });
    defined(s.children[0]).emitExit(0);
    expect(l.messages).toEqual([]);
  });

  test("error followed by exit logs only once", () => {
    const s = fakeSpawner();
    const l = logger();
    openBrowser(URL_UNDER_TEST, { command: "open", spawn: s.spawn, log: l.log });
    defined(s.children[0]).emitError(new Error("ENOENT"));
    defined(s.children[0]).emitExit(1);
    expect(l.messages).toHaveLength(1);
  });

  test("synchronous spawn throw is logged and not rethrown", () => {
    const l = logger();
    const throwing: Spawner = () => {
      throw new Error("EACCES");
    };
    expect(() =>
      openBrowser(URL_UNDER_TEST, { command: "open", spawn: throwing, log: l.log }),
    ).not.toThrow();
    expect(l.messages).toHaveLength(1);
    expect(l.messages[0]).toContain("Could not open the browser");
    expect(l.messages[0]).toContain(URL_UNDER_TEST);
  });
});
