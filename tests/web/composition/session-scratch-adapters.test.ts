import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { domainError, err, idOf, ok } from "@livespec/contracts";
import { DEFAULT_PROJECT_SETTINGS } from "@livespec/projects";
import type { BuildFolders } from "@livespec/repo-git";
import {
  cleanupTemp,
  gitSync,
  isolatedGitEnv,
  makeTemp,
} from "../../../packages/repo-git/tests/support/temp.ts";
import {
  openFoldersOf,
  projectsRootsOf,
  sessionScratchOf,
} from "../../../apps/web/src/lib/server/composition/session-scratch-adapters.ts";

const silent = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
  child: () => silent,
};

type Deps = Parameters<typeof sessionScratchOf>[1];
type Get = Deps["settings"]["get"];
type List = Deps["projects"]["list"];
const deps = (get: Get, list: List): Deps => ({
  settings: { get },
  projects: { list, get: async () => err(domainError("project-not-found", "gone")) },
  home: "/nowhere",
  logger: silent,
});

const broken = () => Promise.reject(new Error("store is down"));
const settings: Get = async () => ({
  version: 1,
  value: {
    projectsRoot: "/projects",
    limits: { totalSessions: 4, shapingSessions: 1 },
    reviewerIndependence: true,
    outboxRetentionDays: 7,
  },
});
const projects: List = async () => [];
const settingsAt =
  (projectsRoot: string): Get =>
  async () => {
    const stored = await settings();
    return { ...stored, value: { ...stored.value, projectsRoot } };
  };

const owner = {
  id: idOf("session", "0b9f6a52-1111-4222-8333-944445555666"),
  role: "scout" as const,
  cwd: "/projects/o/r",
  projectId: idOf("project", "project-1"),
};

let dataDir: string;
beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), "scratch-adapters-"));
});
afterEach(() => rm(dataDir, { recursive: true, force: true }));

test.each([
  ["settings", broken, projects],
  ["projects", settings, broken],
])("roots cannot be read when the %s read rejects", async (_name, get, list) => {
  const d = deps(get, list);
  await expect(projectsRootsOf(d.settings, d.projects)()).rejects.toThrow("store is down");
  expect(await sessionScratchOf(dataDir, d).prepare(owner)).toMatchObject({
    ok: false,
    error: { code: "scratch-failed" },
  });
});

test("an app without a data directory makes no scratch folder and removes none", async () => {
  const scratch = sessionScratchOf(undefined, deps(broken, broken));
  for (const method of ["prepare", "reopen"] as const) {
    expect(await scratch[method](owner)).toMatchObject({
      ok: false,
      error: { code: "scratch-failed", message: "no data directory" },
    });
  }
  await scratch.remove(owner.id);
  await scratch.sweep(async () => false);
});

describe("folders opened for a session that builds", () => {
  let base: string;
  let home: string;
  let projectsRoot: string;
  let checkout: string;
  let data: string;
  beforeEach(async () => {
    base = await realpath(await mkdtemp(join(tmpdir(), "open-folders-")));
    home = join(base, "home");
    projectsRoot = join(base, "projects");
    checkout = join(projectsRoot, "o/r");
    data = join(base, "data");
    await mkdir(data);
    await mkdir(home);
    await mkdir(checkout, { recursive: true });
  });
  afterEach(() => rm(base, { recursive: true, force: true }));

  const found = (
    folders: readonly string[],
    refused: Awaited<ReturnType<BuildFolders["open"]>>["refused"] = [],
  ): BuildFolders => ({ open: async () => ({ folders, refused }) });

  const open = (
    buildFolders: BuildFolders,
    at = home,
    o: { setting?: readonly string[]; locked?: readonly string[]; roots?: readonly string[] } = {},
  ) =>
    openFoldersOf({
      projects: {
        get: async () => {
          const value = { ...DEFAULT_PROJECT_SETTINGS, writableFolders: o.setting ?? [] };
          return ok({ settings: { version: 1, value } } as never);
        },
      },
      home: at,
      buildFolders,
    })(
      { ...owner, role: "reviewer", cwd: checkout },
      o.locked ?? [projectsRoot, data],
      o.roots ?? [projectsRoot],
    );

  test("the build folders and the caches that exist are opened", async () => {
    await mkdir(join(home, ".npm"));
    await mkdir(join(home, ".cargo"));
    await writeFile(join(home, ".cargo/.package-cache"), "");
    expect(await open(found([join(checkout, "target")]))).toEqual({
      paths: [join(checkout, "target"), join(home, ".npm")],
      files: [join(home, ".cargo/.package-cache")],
      warnings: [],
    });
  });

  test("one warning names every folder that is not opened", async () => {
    const refused = [
      { folder: "src", reason: "not-ignored" },
      { folder: "gen", reason: "link" },
    ] as const;
    expect((await open(found([], refused), home, { setting: ["src", "gen"] })).warnings).toEqual([
      "writable folders not opened: src (not-ignored), gen (link)",
    ]);
  });

  test.each<[string, () => string]>([
    ["linked into the projects root", () => checkout],
    ["that holds the projects root", () => base],
    ["linked into the data directory", () => data],
    ["that is the home folder", () => home],
  ])("a cache %s is left out without a warning", async (_case, target) => {
    await symlink(target(), join(home, ".npm"));
    expect(await open(found([]))).toEqual({ paths: [], files: [], warnings: [] });
  });

  test("a cache that holds a program folder is left out", async () => {
    await mkdir(join(home, ".bun/install"), { recursive: true });
    await mkdir(join(home, ".bun/bin"));
    await symlink(join(home, ".bun"), join(home, ".bun/install/cache"));
    expect((await open(found([]))).paths).toEqual([]);
  });

  test.each<[string, string]>([
    ["is", "program"],
    ["lies in", "program/below"],
  ])("a cache that %s a program folder is left out", async (_case, below) => {
    const target = join(home, below.replace("program", ".rustup"));
    await mkdir(target, { recursive: true });
    await symlink(target, join(home, ".npm"));
    expect((await open(found([]))).paths).toEqual([]);
  });

  test.each<[string, (at: (name: string) => string) => string]>([
    ["is", (at) => at("gen")],
    ["holds", (at) => at("gen/data")],
  ])("a build folder that %s a locked path is left out", async (_case, lockedAt) => {
    const at = (name: string) => join(checkout, name);
    const locked = [projectsRoot, lockedAt(at)];
    expect(
      await open(found([at("gen"), at("target")]), home, { locked, setting: ["gen"] }),
    ).toEqual({
      paths: [at("target")],
      files: [],
      warnings: ["writable folders not opened: gen (locked)"],
    });
  });

  test("a build folder that lies in the data directory is left out", async () => {
    const at = (name: string) => join(checkout, name);
    const locked = [projectsRoot, checkout];
    const opened = await open(found([at("target")]), home, { locked, setting: [] });
    expect(opened).toEqual({ paths: [], files: [], warnings: [] });
  });

  test("an outer root that holds the checkout closes no build folder", async () => {
    const inner = join(projectsRoot, "o");
    const target = join(checkout, "target");
    const roots = [projectsRoot, inner];
    const opened = await open(found([target]), home, { locked: [...roots, data], roots });
    expect(opened.paths).toEqual([target]);
  });

  test("one warning names refused and locked setting folders in setting order", async () => {
    const at = (name: string) => join(checkout, name);
    const refused = [{ folder: "src", reason: "not-ignored" }] as const;
    const opened = await open(found([at("gen")], refused), home, {
      locked: [projectsRoot, at("gen/data")],
      setting: ["gen/sub", "src"],
    });
    expect(opened.warnings).toEqual([
      "writable folders not opened: gen/sub (locked), src (not-ignored)",
    ]);
  });

  test("one warning names setting folders, then found ones, without control characters", async () => {
    const refused = [
      { folder: "src", reason: "not-ignored" },
      { folder: "target", reason: "git-data" },
      { folder: "odd\nname", reason: "failed" },
    ] as const;
    expect((await open(found([], refused), home, { setting: ["src"] })).warnings).toEqual([
      "writable folders not opened: src (not-ignored), target (git-data), odd?name (failed)",
    ]);
  });

  test("a found folder that holds a git repository is named in the session's warning", async () => {
    const env = isolatedGitEnv(makeTemp());
    try {
      gitSync(checkout, env, "init", "-q");
      await writeFile(join(checkout, ".gitignore"), "target/\n");
      await mkdir(join(checkout, "target/tmp/repo"), { recursive: true });
      gitSync(join(checkout, "target/tmp/repo"), env, "init", "-q");
      const d = deps(settingsAt(projectsRoot), projects);
      const value = { ...DEFAULT_PROJECT_SETTINGS, writableFolders: [] };
      const get = async () => ok({ settings: { version: 1, value } } as never);
      const scratch = sessionScratchOf(data, { ...d, projects: { ...d.projects, get }, home });
      const prepared = await scratch.prepare({ ...owner, role: "reviewer", cwd: checkout });
      expect(prepared).toMatchObject({
        ok: true,
        value: { warnings: ["writable folders not opened: target (git-data)"] },
      });
    } finally {
      cleanupTemp();
    }
  });

  test("a project that cannot be read is logged with its code", async () => {
    const logged: unknown[] = [];
    const logger = { ...silent, warn: (_msg: string, fields?: unknown) => logged.push(fields) };
    const scratch = sessionScratchOf(data, {
      ...deps(settingsAt(projectsRoot), projects),
      home,
      logger,
    });
    await scratch.prepare({ ...owner, role: "reviewer", cwd: checkout });
    expect(logged).toEqual([expect.objectContaining({ code: "project-not-found" })]);
  });

  test("a lock file that is a link is left out", async () => {
    await mkdir(join(home, ".cargo"));
    await writeFile(join(checkout, "lock"), "");
    await symlink(join(checkout, "lock"), join(home, ".cargo/.package-cache"));
    expect((await open(found([]))).files).toEqual([]);
  });

  test("a home folder reached through a link does not open a locked cache", async () => {
    await symlink(home, join(base, "linked-home"));
    await symlink(checkout, join(home, ".npm"));
    expect((await open(found([]), join(base, "linked-home"))).paths).toEqual([]);
  });

  test.each<[string, () => string]>([
    ["outside the checkout", () => projectsRoot],
    ["the checkout itself", () => checkout],
  ])("a build folder that is %s fails", async (_case, folder) => {
    await expect(open(found([folder()]))).rejects.toThrow("outside its checkout");
  });

  test("a project that cannot be read rejects", async () => {
    const d = deps(broken, projects);
    const openFolders = openFoldersOf({ ...d, buildFolders: found([]) });
    await expect(
      openFolders({ ...owner, cwd: checkout }, [projectsRoot], []),
    ).rejects.toMatchObject({ code: "project-not-found" });
  });
});
