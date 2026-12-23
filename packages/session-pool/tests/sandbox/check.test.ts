import { describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createAgentSandbox, type SandboxRunner } from "../../src/sandbox/sandbox.ts";

const found = () => "/usr/bin/bwrap";

/** A sandbox program that lets the probe write the folders named in `writes`. */
function prober(writes: () => readonly ("locked" | "scratch")[], stderr = "") {
  const calls: string[] = [];
  const run: SandboxRunner = async ({ args }) => {
    const [locked = "", scratch = ""] = args.slice(-2);
    const folders = { locked, scratch };
    calls.push(dirname(locked));
    for (const name of writes()) writeFileSync(join(folders[name], "probe"), "x\n");
    return { code: 0, stderr };
  };
  return { calls, run };
}

const linux = (run: SandboxRunner) =>
  createAgentSandbox({ platform: "linux", which: found, run }).check();

describe("sandbox check", () => {
  test("Linux without bwrap", async () => {
    const p = prober(() => ["scratch"]);
    const sandbox = createAgentSandbox({ platform: "linux", which: () => null, run: p.run });
    expect(await sandbox.check()).toEqual({ ok: false, reason: "bwrap is not installed" });
    expect(p.calls).toEqual([]);
  });

  test("Unsupported platform", async () => {
    const p = prober(() => ["scratch"]);
    const sandbox = createAgentSandbox({ platform: "win32", which: found, run: p.run });
    expect(await sandbox.check()).toEqual({
      ok: false,
      reason: "sandboxes are not supported on win32",
    });
    expect(p.calls).toEqual([]);
  });

  test("passes when only the scratch write worked, and removes its folder", async () => {
    const p = prober(() => ["scratch"]);
    expect(await linux(p.run)).toEqual({ ok: true });
    expect(existsSync(p.calls[0] ?? "")).toBe(false);
  });

  test("a probe folder that cannot be removed does not change the verdict", async () => {
    let stuck = "";
    const run: SandboxRunner = async ({ args }) => {
      const scratch = args.at(-1) ?? "";
      writeFileSync(join(scratch, "probe"), "x\n");
      stuck = join(dirname(scratch), "stuck");
      mkdirSync(join(stuck, "kept"), { recursive: true });
      chmodSync(stuck, 0o555);
      return { code: 0, stderr: "" };
    };
    try {
      expect(await linux(run)).toEqual({ ok: true });
    } finally {
      chmodSync(stuck, 0o755);
      rmSync(dirname(stuck), { recursive: true, force: true });
    }
  });

  test("Sandbox that does not lock", async () => {
    const p = prober(() => ["locked", "scratch"]);
    expect(await linux(p.run)).toEqual({ ok: false, reason: "the sandbox did not lock a folder" });
  });

  test("a sandbox that does not start reports the first stderr line, cut", async () => {
    const line = "bwrap: ".padEnd(300, "x");
    const p = prober(() => [], `${line}\nsecond line\n`);
    expect(await linux(p.run)).toEqual({
      ok: false,
      reason: `the sandbox did not start: ${line.slice(0, 200)}`,
    });
  });

  test("a runner that rejects is a failed check", async () => {
    const run: SandboxRunner = () => Promise.reject(new Error("secret"));
    expect(await linux(run)).toEqual({ ok: false, reason: "the sandbox did not start" });
  });

  test("a probe folder that cannot be made is a failed check", async () => {
    const p = prober(() => ["scratch"]);
    const before = process.env.TMPDIR;
    process.env.TMPDIR = "/dev/null/no-such-folder";
    try {
      expect(await linux(p.run)).toEqual({ ok: false, reason: "the sandbox did not start" });
    } finally {
      if (before === undefined) delete process.env.TMPDIR;
      else process.env.TMPDIR = before;
    }
    expect(p.calls).toEqual([]);
  });

  test("a lookup that throws is a failed check, and is tried again", async () => {
    let broken = true;
    const p = prober(() => ["scratch"]);
    const which = () => {
      if (broken) throw new Error("secret");
      return found();
    };
    const sandbox = createAgentSandbox({ platform: "linux", which, run: p.run });
    expect(await sandbox.check()).toEqual({ ok: false, reason: "the sandbox did not start" });
    broken = false;
    expect(await sandbox.check()).toEqual({ ok: true });
  });

  test("Fixed host is noticed", async () => {
    let fixed = false;
    const p = prober(() => (fixed ? ["scratch"] : []));
    const sandbox = createAgentSandbox({ platform: "linux", which: found, run: p.run });
    expect((await sandbox.check()).ok).toBe(false);
    fixed = true;
    expect(await sandbox.check()).toEqual({ ok: true });
    expect(await sandbox.check()).toEqual({ ok: true });
    expect(p.calls).toHaveLength(2);
  });

  test("a bwrap installed after a failed check is found", async () => {
    let installed = false;
    const p = prober(() => ["scratch"]);
    const sandbox = createAgentSandbox({
      platform: "linux",
      which: () => (installed ? found() : null),
      run: p.run,
    });
    expect((await sandbox.check()).ok).toBe(false);
    installed = true;
    expect(await sandbox.check()).toEqual({ ok: true });
  });

  test("sessions start through the program that passed the check", async () => {
    let current = "/usr/bin/bwrap";
    const p = prober(() => ["scratch"]);
    const sandbox = createAgentSandbox({ platform: "linux", which: () => current, run: p.run });
    const wrapped = () =>
      sandbox.wrap(
        { command: "agent", args: [] },
        { lockedPaths: ["/locked"], scratch: "/scratch", tmp: "/scratch/tmp" },
      ).command;
    current = "/before/bwrap";
    expect(wrapped()).toBe("/before/bwrap");
    current = "/usr/bin/bwrap";
    expect(await sandbox.check()).toEqual({ ok: true });
    current = "/planted/bwrap";
    expect(wrapped()).toBe("/usr/bin/bwrap");
  });

  test("concurrent checks share one run", async () => {
    const p = prober(() => ["scratch"]);
    const sandbox = createAgentSandbox({ platform: "linux", which: found, run: p.run });
    await Promise.all([sandbox.check(), sandbox.check()]);
    expect(p.calls).toHaveLength(1);
  });
});
