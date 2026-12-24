import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { SessionConfinement } from "@livespec/contracts";
import { NO_SANDBOX_ACCESS, type SandboxAccess } from "../../src/domain/sandbox-access.ts";
import { createAgentSandbox, noAgentSandbox } from "../../src/sandbox/sandbox.ts";
import { FOUND, freshDataDir, prober, removeDataDirs } from "./support.ts";

afterEach(removeDataDirs);

function fixture(o: { which?: () => string | null } = {}) {
  const base = freshDataDir();
  const home = join(base, "home");
  const dataDir = join(base, "data");
  const projects = join(home, "projects");
  const scratch = join(projects, ".livespec/i/s");
  for (const dir of [dataDir, join(scratch, "tmp")]) mkdirSync(dir, { recursive: true });
  const confinement: SessionConfinement = {
    lockedPaths: [projects, dataDir],
    scratch,
    tmp: join(scratch, "tmp"),
    writablePaths: [],
    writableFiles: [],
  };
  const sandbox = createAgentSandbox({
    dataDir,
    home,
    platform: "darwin",
    which: o.which ?? FOUND,
    run: prober(() => ["scratch"]).run,
    gitConfigFiles: async () => [],
  });
  const wrap = (access: SandboxAccess = NO_SANDBOX_ACCESS) =>
    sandbox.wrap({ command: "agent", args: ["-x"], path: "" }, confinement, access);
  return { base, home, dataDir, projects, sandbox, confinement, wrap };
}

const profileOf = (args: readonly string[]) => args[args.indexOf("--profile") + 1] ?? "";

describe("wrap", () => {
  test("runs the agent through nono wrap with a private profile file", async () => {
    const f = fixture();
    const wrapped = await f.wrap();
    const file = profileOf(wrapped.args);
    expect(wrapped.command).toBe(FOUND());
    expect(wrapped.args).toEqual(["--silent", "wrap", "--profile", file, "--", "agent", "-x"]);
    expect(dirname(file)).toBe(join(f.dataDir, "sandbox"));
    expect(file).toEndWith(".json");
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(statSync(dirname(file)).mode & 0o777).toBe(0o700);
    expect(JSON.parse(readFileSync(file, "utf8"))).toMatchObject({ extends: "default" });
    await wrapped.release();
    expect(existsSync(file)).toBe(false);
    await wrapped.release();
  });

  test("a check after a wrap keeps that profile file", async () => {
    const f = fixture();
    const wrapped = await f.wrap();
    await f.sandbox.check();
    expect(existsSync(profileOf(wrapped.args))).toBe(true);
  });

  test("leaves out what does not exist and a writable file that is a link", async () => {
    const f = fixture();
    mkdirSync(join(f.home, ".claude"));
    mkdirSync(join(f.home, "dotfiles"));
    writeFileSync(join(f.home, "dotfiles/claude.json"), "{}");
    symlinkSync(join(f.home, "dotfiles/claude.json"), join(f.home, ".claude.json"));
    const wrapped = await f.wrap({
      write: ["~/.claude", "~/.npm"],
      writeFiles: ["~/.claude.json"],
      read: ["~/.agents"],
      keychain: true,
    });
    const text = readFileSync(profileOf(wrapped.args), "utf8");
    expect(text).not.toContain("claude.json");
    expect(text).not.toContain(".npm");
    expect(text).not.toContain(".agents");
    expect(text).not.toContain("Keychains");
    expect(text).toContain(join(f.home, ".claude"));
  });

  test("names a linked folder twice to read it, and only its real path to write it", async () => {
    const f = fixture();
    for (const name of ["skills", "state"]) {
      mkdirSync(join(f.home, "dotfiles", name), { recursive: true });
      symlinkSync(join(f.home, "dotfiles", name), join(f.home, name));
    }
    const wrapped = await f.wrap({ ...NO_SANDBOX_ACCESS, read: ["~/skills"], write: ["~/state"] });
    const { filesystem } = JSON.parse(readFileSync(profileOf(wrapped.args), "utf8"));
    expect(filesystem.read).toContain(join(f.home, "skills"));
    expect(filesystem.read).toContain(join(f.home, "dotfiles/skills"));
    expect(filesystem.allow).toContain(join(f.home, "dotfiles/state"));
    expect(filesystem.allow).not.toContain(join(f.home, "state"));
  });

  test("opens the keychain folder that exists", async () => {
    const f = fixture();
    mkdirSync(join(f.home, "Library/Keychains"), { recursive: true });
    const wrapped = await f.wrap({ ...NO_SANDBOX_ACCESS, keychain: true });
    expect(JSON.parse(readFileSync(profileOf(wrapped.args), "utf8"))).toMatchObject({
      filesystem: { bypass_protection: [join(f.home, "Library/Keychains")] },
    });
  });

  test.each(["write", "read", "writeFiles"] as const)(
    "rejects an access %s path that reaches a locked path",
    async (field) => {
      const f = fixture();
      if (field === "writeFiles") {
        writeFileSync(join(f.home, "state"), "");
        const locked = { ...f.confinement, lockedPaths: [join(f.home, "state")] };
        const access = { ...NO_SANDBOX_ACCESS, writeFiles: ["~/state"] };
        const wrapping = f.sandbox.wrap({ command: "agent", args: [], path: "" }, locked, access);
        expect(await wrapping.catch((error: unknown) => String(error))).toContain("locked");
        return;
      }
      for (const path of [f.home, f.projects]) {
        const wrapping = f.wrap({ ...NO_SANDBOX_ACCESS, [field]: [path] });
        expect(await wrapping.catch((error: unknown) => String(error))).toContain("locked");
      }
    },
  );

  test("looks nono up itself without an earlier check, and uses the one that passed", async () => {
    let current: string | null = "/before/nono";
    const f = fixture({ which: () => current });
    expect((await f.wrap()).command).toBe("/before/nono");
    current = FOUND();
    expect(await f.sandbox.check()).toEqual({ ok: true });
    current = "/planted/nono";
    expect((await f.wrap()).command).toBe(FOUND());
  });

  test("rejects on a host without nono", async () => {
    const f = fixture({ which: () => null });
    expect(await f.wrap().catch((error: unknown) => String(error))).toContain(
      "nono is not installed",
    );
  });
});

describe("noAgentSandbox", () => {
  test("fails the check and every wrap with its reason", async () => {
    const sandbox = noAgentSandbox("no data directory");
    const { confinement } = fixture();
    expect(await sandbox.check()).toEqual({ ok: false, reason: "no data directory" });
    expect(sandbox.objection(confinement)).toBe("no data directory");
    const wrapping = sandbox.wrap(
      { command: "agent", args: [], path: "" },
      confinement,
      NO_SANDBOX_ACCESS,
    );
    expect(await wrapping.catch((error: unknown) => String(error))).toContain("no data directory");
  });
});

describe("objection", () => {
  test("names projects in a temporary folder", () => {
    const f = fixture();
    expect(f.sandbox.objection(f.confinement)).toBeUndefined();
    expect(f.sandbox.objection({ ...f.confinement, lockedPaths: ["/tmp/projects"] })).toBe(
      "the projects lie in a temporary folder",
    );
  });
});
