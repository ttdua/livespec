import { afterEach, describe, expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  symlinkSync,
  writeFileSync,
  rmSync,
} from "node:fs";
import { dirname, join } from "node:path";
import type { SessionConfinement } from "@livespec/contracts";
import { NO_SANDBOX_ACCESS, type SandboxAccess } from "../../src/domain/sandbox-access.ts";
import { SandboxRefusal } from "../../src/sandbox/refusal.ts";
import { createAgentSandbox, noAgentSandbox } from "../../src/sandbox/sandbox.ts";
import { recordingLogger } from "../testing/testbed.ts";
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
  const logger = recordingLogger();
  const sandbox = createAgentSandbox({
    dataDir,
    logger,
    home,
    platform: "darwin",
    env: { ...process.env, HOME: home },
    which: o.which ?? FOUND,
    run: prober(() => ["scratch"]).run,
    gitConfigFiles: async () => [],
  });
  const wrap = (access: SandboxAccess = NO_SANDBOX_ACCESS, opened = {}) =>
    sandbox.wrap(
      { command: "agent", args: ["-x"], path: "" },
      { ...confinement, ...opened },
      access,
    );
  return { base, home, dataDir, projects, logger, sandbox, confinement, wrap };
}

const profileOf = (args: readonly string[]) => args[args.indexOf("--profile") + 1] ?? "";

describe("wrap", () => {
  test("git lists its configuration with the given environment", async () => {
    const f = fixture();
    const config = join(f.base, "own-gitconfig");
    writeFileSync(config, "[user]\n\tname = own\n");
    const sandbox = createAgentSandbox({
      dataDir: f.dataDir,
      logger: f.logger,
      platform: "darwin",
      env: { PATH: process.env.PATH, HOME: f.home, GIT_CONFIG_GLOBAL: config },
      which: FOUND,
    });
    const wrapped = await sandbox.wrap(
      { command: "agent", args: [], path: "" },
      f.confinement,
      NO_SANDBOX_ACCESS,
    );
    expect(readFileSync(profileOf(wrapped.args), "utf8")).toContain(config);
  });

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

  test.skipIf(process.getuid?.() === 0)(
    "a profile file that cannot be removed is logged",
    async () => {
      const f = fixture();
      const wrapped = await f.wrap();
      const folder = dirname(profileOf(wrapped.args));
      chmodSync(folder, 0o500);
      try {
        await wrapped.release();
      } finally {
        chmodSync(folder, 0o700);
      }
      expect(f.logger.logs).toEqual([
        { level: "warn", msg: "sandbox profile not removed", fields: { code: "EACCES" } },
      ]);
    },
  );

  test.each([
    ["linux", true],
    ["darwin", false],
  ] as const)("on %s the system's compiler folders are read: %p", async (platform, opened) => {
    const f = fixture();
    const sandbox = createAgentSandbox({
      dataDir: f.dataDir,
      logger: f.logger,
      home: f.home,
      platform,
      env: { HOME: f.home },
      which: FOUND,
      gitConfigFiles: async () => [],
    });
    const wrapped = await sandbox.wrap(
      { command: "agent", args: [], path: "" },
      f.confinement,
      NO_SANDBOX_ACCESS,
    );
    const { filesystem } = JSON.parse(readFileSync(profileOf(wrapped.args), "utf8"));
    // Only the folders this host has are named.
    for (const folder of ["/usr/libexec", "/usr/include"]) {
      expect({ folder, read: filesystem.read.includes(folder) }).toEqual({
        folder,
        read: opened && existsSync(folder),
      });
    }
    expect(filesystem.allow).not.toContain("/usr/libexec");
  });

  test("a check after a wrap keeps that profile file", async () => {
    const f = fixture();
    const wrapped = await f.wrap();
    await f.sandbox.check();
    expect(existsSync(profileOf(wrapped.args))).toBe(true);
  });

  test("opens only what is still the folder or file it was at prepare", async () => {
    const f = fixture();
    const at = (name: string) => join(f.home, name);
    for (const name of ["kept", "gone", "linked", "file-now", "parent/below", "elsewhere/below"]) {
      mkdirSync(at(name), { recursive: true });
    }
    for (const name of ["kept.lock", "gone.lock", "linked.lock", "folder.lock", "parent/in.lock"]) {
      writeFileSync(at(name), "");
    }
    writeFileSync(at("elsewhere/in.lock"), "");
    const opened = {
      writablePaths: ["kept", "gone", "linked", "file-now", "parent/below"].map(at),
      writableFiles: ["kept.lock", "gone.lock", "linked.lock", "folder.lock", "parent/in.lock"].map(
        at,
      ),
    };
    rmSync(at("gone"), { recursive: true });
    rmSync(at("gone.lock"));
    rmSync(at("linked"), { recursive: true });
    symlinkSync(at("elsewhere"), at("linked"));
    rmSync(at("linked.lock"));
    symlinkSync(at("elsewhere/in.lock"), at("linked.lock"));
    rmSync(at("file-now"), { recursive: true });
    writeFileSync(at("file-now"), "");
    rmSync(at("folder.lock"));
    mkdirSync(at("folder.lock"));
    rmSync(at("parent"), { recursive: true });
    symlinkSync(at("elsewhere"), at("parent"));

    const text = readFileSync(profileOf((await f.wrap(NO_SANDBOX_ACCESS, opened)).args), "utf8");

    expect(text).toContain(`"${at("kept")}"`);
    expect(text).toContain(at("kept.lock"));
    for (const name of ["gone", "linked", "file-now", "parent", "elsewhere", "folder.lock"]) {
      expect(text).not.toContain(at(name));
    }
  });

  test.each<[string, string, "write" | "writeFiles"]>([
    ["holds a program folder", ".cargo", "write"],
    ["is a program folder", ".rustup", "write"],
    ["lies in a program folder", ".bun/bin/state", "write"],
    ["is a file in a program folder", "go/bin/tool", "writeFiles"],
  ])("refuses agent state that %s", async (_case, target, part) => {
    const f = fixture();
    const path = join(f.home, target);
    mkdirSync(part === "write" ? path : dirname(path), { recursive: true });
    if (part === "writeFiles") writeFileSync(path, "");
    else symlinkSync(path, join(f.home, ".claude"));
    const state = part === "write" ? "~/.claude" : `~/${target}`;
    const wrapping = f.wrap({ ...NO_SANDBOX_ACCESS, [part]: [state] });
    await expect(wrapping).rejects.toThrow("program folder");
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
      const paths = field === "read" ? [f.projects] : [f.projects, join(f.projects, ".livespec")];
      for (const path of paths) {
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

const refusalOf = (wrapping: Promise<unknown>) =>
  wrapping.then(
    () => "wrapped",
    (error: unknown) => (error instanceof SandboxRefusal ? error.message : String(error)),
  );

const LOCKED = "lies in a locked folder or holds one";
const WIDE = "is, or holds, the home folder or ~/.local";

describe("the agent's own folders and a locked path", () => {
  /** A fixture with `~/name` linked to `target`, which is made as a folder. */
  function linkedInto(name: string, target: (f: ReturnType<typeof fixture>) => string) {
    const f = fixture();
    const real = target(f);
    mkdirSync(real, { recursive: true });
    symlinkSync(real, join(f.home, name));
    return f;
  }

  test.each([
    ["the projects root", (f: ReturnType<typeof fixture>) => join(f.projects, "dotfiles/claude")],
    ["the data directory", (f: ReturnType<typeof fixture>) => join(f.dataDir, "claude")],
  ])("refuses a state folder that lies in %s", async (_, target) => {
    const f = linkedInto(".claude", target);
    const reason = await refusalOf(f.wrap({ ...NO_SANDBOX_ACCESS, write: ["~/.claude"] }));
    expect(reason).toContain(`state folder ${LOCKED}`);
    expect(reason).not.toContain(f.base);
  });

  test("refuses a state file that lies in a locked path", async () => {
    const f = fixture();
    writeFileSync(join(f.projects, "claude.json"), "{}");
    const access = { ...NO_SANDBOX_ACCESS, writeFiles: ["~/projects/claude.json"] };
    expect(await refusalOf(f.wrap(access))).toContain(`state file ${LOCKED}`);
  });

  test("refuses a state file that a linked parent folder leads into a locked path", async () => {
    const f = linkedInto("state", (made) => join(made.projects, "dotfiles"));
    writeFileSync(join(f.projects, "dotfiles/claude.json"), "{}");
    const access = { ...NO_SANDBOX_ACCESS, writeFiles: ["~/state/claude.json"] };
    expect(await refusalOf(f.wrap(access))).toContain(`state file ${LOCKED}`);
  });

  test("refuses a keychain folder inside a locked path", async () => {
    const f = fixture();
    mkdirSync(join(f.home, "Library/Keychains"), { recursive: true });
    const wrapping = f.sandbox.wrap(
      { command: "agent", args: [], path: "" },
      { ...f.confinement, lockedPaths: [join(f.home, "Library")] },
      { ...NO_SANDBOX_ACCESS, keychain: true },
    );
    expect(await refusalOf(wrapping)).toContain(`keychain folder ${LOCKED}`);
  });

  test("reads a folder inside a locked path, which is readable anyway", async () => {
    const f = linkedInto(".agents", (made) => join(made.projects, "dotfiles/agents"));
    const wrapped = await f.wrap({ ...NO_SANDBOX_ACCESS, read: ["~/.agents"] });
    expect(wrapped.command).toBe(FOUND());
  });

  test.each([
    ["write", ".claude", "state folder", (f: ReturnType<typeof fixture>) => f.home],
    ["write", ".claude", "state folder", (f: ReturnType<typeof fixture>) => f.base],
    ["write", ".claude", "state folder", (f: ReturnType<typeof fixture>) => join(f.home, ".local")],
    ["read", ".agents", "readable folder", (f: ReturnType<typeof fixture>) => f.home],
    [
      "read",
      ".agents",
      "readable folder",
      (f: ReturnType<typeof fixture>) => join(f.home, ".local"),
    ],
  ] as const)("refuses to %s ~/%s linked to a folder that wide", async (field, name, kind, to) => {
    const f = linkedInto(name, to);
    const wrapping = f.sandbox.wrap(
      { command: "agent", args: [], path: "" },
      { ...f.confinement, lockedPaths: [f.dataDir + "-other"] },
      { ...NO_SANDBOX_ACCESS, [field]: [`~/${name}`] },
    );
    const reason = await refusalOf(wrapping);
    expect(reason).toContain(`${kind} ${WIDE}`);
    expect(reason).not.toContain(f.base);
  });

  test("reads a linked state folder under its link name too, but no linked state file", async () => {
    const f = linkedInto(".claude", (made) => join(made.home, "dotfiles/claude"));
    writeFileSync(join(f.home, "dotfiles/claude.json"), "{}");
    symlinkSync(join(f.home, "dotfiles/claude.json"), join(f.home, ".claude.json"));
    const access = { ...NO_SANDBOX_ACCESS, write: ["~/.claude"], writeFiles: ["~/.claude.json"] };
    const wrapped = await f.wrap(access);
    const { filesystem } = JSON.parse(readFileSync(profileOf(wrapped.args), "utf8"));
    expect(filesystem.allow).toContain(join(f.home, "dotfiles/claude"));
    expect(filesystem.allow).not.toContain(join(f.home, ".claude"));
    expect(filesystem.read).toContain(join(f.home, ".claude"));
    expect(JSON.stringify(filesystem)).not.toContain("claude.json");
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
