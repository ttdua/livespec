import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmod, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { listGitConfigFiles, hostPaths } from "../../src/sandbox/host-paths.ts";
import { recordingLogger } from "../testing/testbed.ts";

const asRoot = process.getuid?.() === 0;

let home: string;
let logger: ReturnType<typeof recordingLogger>;

beforeEach(async () => {
  logger = recordingLogger();
  home = await realpath(await mkdtemp(join(tmpdir(), "host-paths-")));
});
afterEach(() => rm(home, { recursive: true, force: true }));

const at = (path: string) => join(home, path);

async function folder(path: string): Promise<string> {
  await mkdir(at(path), { recursive: true });
  return at(path);
}

async function file(path: string, content = ""): Promise<string> {
  await mkdir(dirname(at(path)), { recursive: true });
  await writeFile(at(path), content);
  return at(path);
}

async function program(path: string): Promise<string> {
  const made = await file(path, "#!/bin/sh\n");
  await chmod(made, 0o755);
  return made;
}

/** A link at `from` to the program made at `to`. */
async function linked(from: string, to: string): Promise<void> {
  await program(to);
  await mkdir(dirname(at(from)), { recursive: true });
  await symlink(at(to), at(from));
}

const found = (
  o: { path?: readonly string[]; command?: string; git?: () => Promise<readonly string[]> } = {},
) =>
  hostPaths({
    home,
    path: (o.path ?? []).join(":"),
    command: o.command ?? "no-such-agent",
    gitConfigFiles: o.git ?? (async () => []),
    logger,
  });

describe("hostPaths", () => {
  test("reads each existing folder of PATH", async () => {
    const tools = await folder("tools");
    const paths = await found({ path: [tools, at("missing"), "relative", tools] });
    expect(paths.read).toEqual([tools]);
  });

  test("reads the installation folder of the command and of node", async () => {
    await linked("shims/agent", "opt/agent/bin/agent.js");
    await linked("shims/node", "opt/node/bin/node");
    const paths = await found({ path: [at("shims")], command: "agent" });
    expect(paths.read).toEqual([at("shims"), at("opt/agent"), at("opt/node")]);
  });

  test("takes a command given by its path", async () => {
    const command = await program("opt/agent/bin/agent");
    expect((await found({ command })).read).toEqual([at("opt/agent")]);
  });

  test("reads a command given as a link under that name too", async () => {
    await linked("elsewhere/agent", "opt/agent/bin/agent.js");
    const paths = await found({ command: at("elsewhere/agent") });
    expect(paths.read).toEqual([at("elsewhere/agent"), at("opt/agent")]);
  });

  test("reads the folder of a script that lies in no bin folder", async () => {
    await linked("shims/agent", "pkg/dist/cli.js");
    const paths = await found({ path: [at("shims")], command: "agent" });
    expect(paths.read).toEqual([at("shims"), at("pkg/dist")]);
  });

  test("never reads the home folder, a folder above it or ~/.local as a whole", async () => {
    await program(".local/bin/agent");
    await program("bin/node");
    const path = [at(".local/bin"), at("bin"), home, dirname(home), "/", at(".local")];
    const paths = await found({ path, command: "agent" });
    expect(paths.read).toEqual([at(".local/bin"), at("bin")]);
  });

  test.each([".cargo", "go"])("reads only the bin folder of a program in ~/%s", async (folder_) => {
    const command = await program(`${folder_}/bin/agent`);
    const paths = await found({ command, path: [at(`${folder_}/bin`)] });
    expect(paths.read).toEqual([at(`${folder_}/bin`)]);
  });

  test("reads only the bin folder when ~/.cargo is a link", async () => {
    await program("disk/cargo/bin/agent");
    await symlink(at("disk/cargo"), at(".cargo"));
    const paths = await found({ command: at("disk/cargo/bin/agent") });
    expect(paths.read).toEqual([at("disk/cargo/bin"), at(".cargo/bin")]);
  });

  test("reads the toolchain folders that exist", async () => {
    const rustup = await folder(".rustup");
    const config = await file(".cargo/config.toml");
    expect((await found()).read).toEqual([config, rustup]);
  });

  test("never opens the home folder through a linked toolchain folder", async () => {
    await symlink(home, at(".rustup"));
    expect((await found()).read).toEqual([]);
  });

  test("reads the existing git configuration files", async () => {
    const config = await file(".gitconfig");
    await folder("dir");
    const paths = await found({ git: async () => [config, at("missing"), at("dir"), config] });
    expect(paths.readFiles).toEqual([config]);
  });

  test("reads a linked git configuration under both its names", async () => {
    const real = await file("dotfiles/gitconfig");
    await symlink(real, at(".gitconfig"));
    const paths = await found({ git: async () => [at(".gitconfig")] });
    expect(paths.readFiles).toEqual([at(".gitconfig"), real]);
  });

  test("reads a linked folder of PATH under both its names", async () => {
    const real = await folder("dotfiles/tools");
    await symlink(real, at("tools"));
    expect((await found({ path: [at("tools")] })).read).toEqual([at("tools"), real]);
  });

  test("reads neither name of a link that leads to the home folder", async () => {
    await symlink(home, at("everything"));
    expect((await found({ path: [at("everything")] })).read).toEqual([]);
  });

  test("names git's own configuration place when a link leads to nothing there", async () => {
    await symlink(await folder("dotfiles/config"), at(".config"));
    expect((await found()).readFiles).toEqual([at(".config/git/config")]);
  });

  test("goes without git's files when they cannot be listed", async () => {
    const paths = await found({ git: () => Promise.reject(new TypeError(`no git in ${home}`)) });
    expect(paths.readFiles).toEqual([]);
    expect(logger.logs).toEqual([
      { level: "warn", msg: "git files left out of the sandbox", fields: { error: "TypeError" } },
    ]);
  });
});

/** Runs `check` while the folder at `path` may not be entered. */
async function whileClosed(path: string, check: () => Promise<void>): Promise<void> {
  await chmod(at(path), 0o000);
  try {
    await check();
  } finally {
    await chmod(at(path), 0o755);
  }
}

const leftOut = (msg: string) => ({ level: "warn", msg, fields: { code: "EACCES" } });
const GIT_FILE_LEFT_OUT = leftOut("git file left out of the sandbox");

describe("hostPaths and an entry that cannot be checked", () => {
  test.skipIf(asRoot)("PATH folder that cannot be checked", async () => {
    const good = await folder("tools");
    const bad = await folder("closed/tools");
    await whileClosed("closed", async () => {
      expect((await found({ path: [bad, good, bad] })).read).toEqual([good]);
    });
    expect(logger.logs).toEqual([leftOut("folder of PATH left out of the sandbox")]);
  });

  test.skipIf(asRoot)("Git file that cannot be checked", async () => {
    const good = await file(".gitconfig");
    const bad = await file("closed/ignore");
    await whileClosed("closed", async () => {
      expect((await found({ git: async () => [bad, good, bad] })).readFiles).toEqual([good]);
    });
    expect(logger.logs).toEqual([GIT_FILE_LEFT_OUT]);
  });

  test.skipIf(asRoot)("a closed ~/.config is a git file that cannot be checked", async () => {
    await folder(".config");
    await whileClosed(".config", async () => {
      expect((await found()).readFiles).toEqual([]);
    });
    expect(logger.logs).toEqual([GIT_FILE_LEFT_OUT]);
  });

  test.skipIf(asRoot)("a toolchain folder that cannot be checked fails", async () => {
    await folder(".cargo/bin");
    await whileClosed(".cargo", async () => {
      await expect(found()).rejects.toMatchObject({ code: "EACCES" });
    });
  });
});

describe("listGitConfigFiles", () => {
  const list = (env: Readonly<Record<string, string>> = {}) =>
    listGitConfigFiles({ PATH: process.env.PATH, HOME: home, GIT_CONFIG_NOSYSTEM: "1", ...env });
  const userDefaults = (folder_: string) => ["ignore", "attributes"].map((n) => join(folder_, n));

  test("names the global file and what it includes, also under a condition", async () => {
    const main = await file(
      ".gitconfig",
      [
        "[include]",
        "\tpath = always",
        '[includeIf "gitdir:/nowhere/"]',
        "\tpath = ~/sometimes",
        "",
      ].join("\n"),
    );
    await file("always", "[user]\n\tname = a\n");
    await file("sometimes", "[user]\n\tname = b\n");
    expect(new Set(await list())).toEqual(
      new Set([main, at("always"), at("sometimes"), ...userDefaults(at(".config/git"))]),
    );
  });

  test("names the file below .config besides the one in the home folder", async () => {
    const main = await file(".gitconfig", "[user]\n\tname = a\n");
    const other = await file(".config/git/config", "[user]\n\temail = b\n");
    expect(new Set(await list())).toEqual(
      new Set([main, other, ...userDefaults(at(".config/git"))]),
    );
  });

  test("names only the default ignore and attributes files without a configuration", async () => {
    expect(await list()).toEqual(userDefaults(at(".config/git")));
    expect(await list({ XDG_CONFIG_HOME: "" })).toEqual(userDefaults(at(".config/git")));
  });

  test("takes the default files from XDG_CONFIG_HOME, unless it is relative", async () => {
    expect(await list({ XDG_CONFIG_HOME: at("xdg") })).toEqual(userDefaults(at("xdg/git")));
    expect(await list({ XDG_CONFIG_HOME: "xdg" })).toEqual([]);
  });

  test("names the ignore and attributes files the configuration sets", async () => {
    const main = await file(
      ".gitconfig",
      `[core]\n\texcludesFile = ~/my ignore\n\tattributesFile = ${at("attributes")}\n`,
    );
    expect(new Set(await list())).toEqual(
      new Set([main, at("my ignore"), at("attributes"), ...userDefaults(at(".config/git"))]),
    );
  });

  test("leaves out an ignore file that is relative, empty or without a value", async () => {
    const main = await file(
      ".gitconfig",
      "[core]\n\texcludesFile = relative\n\texcludesFile =\n\tattributesFile\n",
    );
    expect(await list()).toEqual([main, ...userDefaults(at(".config/git"))]);
  });
});
