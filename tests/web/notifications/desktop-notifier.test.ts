import { describe, expect, test } from "bun:test";
import type { CommandRunner } from "../../../apps/web/src/lib/features/notifications/server/command-runner.ts";
import {
  SCRIPT,
  desktopNotifierFor,
  notifySendNotifier,
  osascriptNotifier,
  type NotifierDeps,
} from "../../../apps/web/src/lib/features/notifications/server/desktop-notifier.ts";
import type { DesktopNotification } from "../../../apps/web/src/lib/features/notifications/server/ports.ts";
import { capturingLogger, tick, type LogLine } from "./support.ts";

const note = (ask: string, body = "why"): DesktopNotification => ({
  title: ask,
  body,
  url: "http://o/projects/p?d=request:r1",
  kind: "request",
  id: "r1",
});

function setup(run: CommandRunner) {
  const calls: { cmd: string; args: readonly string[] }[] = [];
  const opened: string[] = [];
  const lines: LogLine[] = [];
  const deps: NotifierDeps = {
    run: (cmd, args) => {
      calls.push({ cmd, args });
      return run(cmd, args);
    },
    open: (url) => opened.push(url),
    logger: capturingLogger(lines),
  };
  return { deps, calls, opened, lines };
}
const replying =
  (stdout: string, code: number | null = 0): CommandRunner =>
  async () => ({ code, stdout });

describe("link failure", () => {
  test("A throwing open is logged once at warn", async () => {
    const t = setup(replying("button returned:Open, gave up:false\n"));
    const deps: NotifierDeps = {
      ...t.deps,
      open: () => {
        throw new Error("no browser");
      },
    };
    const n = osascriptNotifier(deps);
    n.notify(note("a"));
    await tick();
    expect(t.lines.filter((l) => l.msg === "desktop notification link failed")).toEqual([
      { level: "warn", msg: "desktop notification link failed", fields: { tool: "osascript" } },
    ]);
    expect(t.lines.some((l) => l.msg === "desktop notification tool failed")).toBe(false);
  });
});

describe("macOS", () => {
  test("Open opens the dialog's link", async () => {
    const t = setup(replying("button returned:Open, gave up:false\n"));
    osascriptNotifier(t.deps).notify(note("a"));
    await tick();
    expect(t.opened).toEqual([note("a").url]);
  });
  test("Later does nothing", async () => {
    const t = setup(replying("button returned:Later, gave up:false\n"));
    osascriptNotifier(t.deps).notify(note("a"));
    await tick();
    expect(t.opened).toEqual([]);
  });
  test("Time-out does nothing", async () => {
    const t = setup(replying("button returned:, gave up:true\n"));
    osascriptNotifier(t.deps).notify(note("a"));
    await tick();
    expect(t.opened).toEqual([]);
  });
  test("Request text cannot change the script", async () => {
    const t = setup(replying(""));
    osascriptNotifier(t.deps).notify(note('-e - "x" & <b>', "body"));
    await tick();
    expect(t.calls).toEqual([
      { cmd: "osascript", args: ["-e", SCRIPT, "--", '-e - "x" & <b>', "body"] },
    ]);
  });
  test("Failing osascript is logged once", async () => {
    const t = setup(replying("", 1));
    const n = osascriptNotifier(t.deps);
    n.notify(note("secret ask"));
    n.notify(note("secret ask"));
    await tick();
    const warns = t.lines.filter((l) => l.level === "warn");
    expect(warns).toHaveLength(1);
    expect(warns[0]?.fields).toEqual({ tool: "osascript" });
    expect(JSON.stringify(t.lines)).not.toContain("secret ask");
    expect(t.opened).toEqual([]);
  });
});

describe("Linux", () => {
  test("Open action opens the dialog's link", async () => {
    const t = setup(replying("open\n"));
    notifySendNotifier(t.deps).notify(note("a"));
    await tick();
    expect(t.opened).toEqual([note("a").url]);
  });
  test("Dismissed notification does nothing", async () => {
    const t = setup(replying(""));
    notifySendNotifier(t.deps).notify(note("a"));
    await tick();
    expect(t.opened).toEqual([]);
  });
  test("Request text cannot add options", async () => {
    const t = setup(replying(""));
    notifySendNotifier(t.deps).notify(note("--hint=int:x:1", "a <b> & c"));
    await tick();
    expect(t.calls[0]?.args).toEqual([
      "--app-name=livespec",
      "--action=open=Open",
      "--wait",
      "--",
      "--hint=int:x:1",
      "a &lt;b&gt; &amp; c",
    ]);
  });
  test("Missing tool is logged once", async () => {
    const t = setup(async () => {
      throw new Error("ENOENT");
    });
    const n = notifySendNotifier(t.deps);
    n.notify(note("secret ask"));
    n.notify(note("secret ask"));
    await tick();
    const warns = t.lines.filter((l) => l.level === "warn");
    expect(warns).toHaveLength(1);
    expect(warns[0]?.fields).toEqual({ tool: "notify-send" });
    expect(JSON.stringify(t.lines)).not.toContain("secret ask");
  });
});

describe("desktopNotifierFor", () => {
  test("Unsupported platform", async () => {
    const t = setup(replying(""));
    const n = desktopNotifierFor({ enabled: true, platform: "win32", deps: t.deps });
    n.notify(note("a"));
    n.notify(note("a"));
    await tick();
    expect(t.calls).toEqual([]);
    const warns = t.lines.filter((l) => l.level === "warn");
    expect(warns).toHaveLength(1);
    expect(warns[0]?.fields).toEqual({ platform: "win32" });
  });
  test("Desktop notifications turned off", async () => {
    const t = setup(replying(""));
    for (const platform of ["darwin", "linux", "win32"] as const) {
      desktopNotifierFor({ enabled: false, platform, deps: t.deps }).notify(note("a"));
    }
    await tick();
    expect(t.calls).toEqual([]);
  });
});
