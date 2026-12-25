import { afterEach, beforeEach, expect, test } from "bun:test";
import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { idOf, type SessionId, type SessionRole } from "@livespec/contracts";
import { isLockingConfinement } from "../../src/sandbox/confinement.ts";
import { installationId } from "../../src/scratch/paths.ts";
import { removeTree } from "../../src/scratch/remove-tree.ts";
import {
  createSessionScratch,
  type ScratchOwner,
  type ScratchPlace,
  type SessionScratchDeps,
} from "../../src/scratch/session-scratch.ts";
import { recordingLogger } from "../testing/testbed.ts";

/** Root passes every mode and access list check, so these tests would prove nothing. */
const asRoot = process.getuid?.() === 0;

let base: string;
let root: string;
let data: string;
let checkout: string;
let roots: string[];
let opened: [ScratchOwner, readonly string[], readonly string[]][];
let logger: ReturnType<typeof recordingLogger>;

const ID = "0b9f6a52-1111-4222-8333-944445555666" as SessionId;
const OTHER = "0b9f6a52-1111-4222-8333-944445555667" as SessionId;

const PROJECT = idOf("project", "project-1");

const owner = (role: SessionRole = "scout", id = ID) => ({
  id,
  role,
  cwd: checkout,
  projectId: PROJECT,
});

const folders = () => ({
  paths: [join(checkout, "target")],
  files: [join(base, "cache.lock")],
  warnings: ["writable folders not opened: src (not-ignored)"],
});

const scratch = (over: Partial<SessionScratchDeps> = {}) =>
  createSessionScratch({
    roots: async () => roots,
    dataDir: data,
    openFolders: async (o, lockedPaths, checkoutRoots) => {
      opened.push([o, lockedPaths, checkoutRoots]);
      return folders();
    },
    logger,
    ...over,
  });

const home = (under = root) => join(under, ".livespec", installationId(data));
const folderOf = (id: SessionId = ID) => join(home(), id);

const exists = (path: string) =>
  lstat(path).then(
    () => true,
    () => false,
  );

const place = async (result: ReturnType<ReturnType<typeof scratch>["prepare"]>) => {
  const r = await result;
  if (!r.ok) throw new Error(r.error.message);
  return r.value;
};

type Writable = { paths: readonly string[]; files: readonly string[] };

const expectConfined = (p: ScratchPlace, open = { paths: [], files: [] } as Writable) => {
  expect(isLockingConfinement(p.confinement)).toBe(true);
  expect(p.confinement).toEqual({
    lockedPaths: [root, data],
    scratch: folderOf(),
    tmp: join(folderOf(), "tmp"),
    writablePaths: open.paths,
    writableFiles: open.files,
  });
};

beforeEach(async () => {
  base = await realpath(await mkdtemp(join(tmpdir(), "session-scratch-")));
  root = join(base, "projects");
  data = join(base, "data");
  checkout = join(root, "owner/repo");
  await mkdir(checkout, { recursive: true });
  await mkdir(data);
  roots = [root];
  opened = [];
  logger = recordingLogger();
});
afterEach(async () => {
  await removeTree(base);
});

test("Scout reads the real checkout", async () => {
  const p = await place(scratch().prepare(owner("scout")));
  expect(p.cwd).toBe(checkout);
  expectConfined(p);
  expect((await lstat(p.confinement.tmp)).mode & 0o777).toBe(0o700);
  expect(await readdir(folderOf())).toEqual(["tmp"]);
});

test.each(["scout", "shaping"] as const)(
  "Scout cannot write to build folders: %s",
  async (role) => {
    const s = scratch();
    for (const p of [await place(s.prepare(owner(role))), await place(s.reopen(owner(role)))]) {
      expectConfined(p);
      expect(p.warnings).toEqual([]);
    }
    expect(opened).toEqual([]);
  },
);

test.each(["reviewer", "verifier"] as const)("a %s works in the checkout", async (role) => {
  const p = await place(scratch().prepare(owner(role)));
  expect(p.cwd).toBe(checkout);
  expectConfined(p, folders());
  expect(p.warnings).toEqual(folders().warnings);
  expect(opened).toEqual([[owner(role), [root, data], [root]]]);
  expect(await readdir(folderOf())).toEqual(["tmp"]);
});

test("every root that holds the checkout is named, and no other", async () => {
  const other = join(base, "other");
  await mkdir(other);
  roots = [root, join(root, "owner"), other];
  await place(scratch().prepare(owner("reviewer")));
  expect(opened[0]?.[2]).toEqual([root, join(root, "owner")]);
});

test("the folders are opened in the real checkout", async () => {
  await symlink(checkout, join(base, "linked"));
  const p = await place(scratch().prepare({ ...owner("reviewer"), cwd: join(base, "linked") }));
  expect(p.cwd).toBe(join(base, "linked"));
  expect(opened[0]?.[0].cwd).toBe(checkout);
});

test("Checkout outside the roots", async () => {
  roots = [join(base, "elsewhere")];
  await mkdir(join(base, "elsewhere"));
  for (const method of ["prepare", "reopen"] as const) {
    const r = await scratch()[method](owner());
    expect(r).toMatchObject({ ok: false, error: { code: "scratch-failed" } });
  }
  expect(await exists(join(root, ".livespec"))).toBe(false);
  expect(await exists(join(base, "elsewhere/.livespec"))).toBe(false);
});

test("an openFolders that rejects fails and leaves no folder", async () => {
  const failing = scratch({
    openFolders: async () => {
      throw new Error(`secret ${root}`);
    },
  });
  const r = await failing.prepare(owner("reviewer"));
  expect(r).toMatchObject({ ok: false, error: { code: "scratch-failed" } });
  expect(JSON.stringify(r)).not.toContain("secret");
  expect(await exists(folderOf())).toBe(false);
});

test.each(["prepare", "reopen"] as const)("%s fails when roots rejects", async (method) => {
  const failing = scratch({ roots: async () => Promise.reject(new Error("no store")) });
  expect(await failing[method](owner())).toMatchObject({
    ok: false,
    error: { code: "scratch-failed" },
  });
});

test.each([".livespec", "installation"])("a linked %s folder is refused", async (level) => {
  const elsewhere = join(base, "elsewhere");
  await mkdir(elsewhere);
  if (level === ".livespec") await symlink(elsewhere, join(root, ".livespec"));
  else {
    await mkdir(join(root, ".livespec"));
    await symlink(elsewhere, home());
  }
  expect((await scratch().prepare(owner())).ok).toBe(false);
  expect(await readdir(elsewhere)).toEqual([]);
});

test("the folders are opened again at a reopen", async () => {
  const first = await place(scratch().prepare(owner("reviewer")));
  opened = [];
  const again = await place(scratch().reopen(owner("reviewer")));
  expect(again).toEqual(first);
  expect(opened).toEqual([[owner("reviewer"), [root, data], [root]]]);
});

test("Session from before the upgrade", async () => {
  const p = await place(scratch().reopen(owner("scout")));
  expect(p.cwd).toBe(checkout);
  expectConfined(p);
  expect(await exists(p.confinement.tmp)).toBe(true);
});

test.each(["reviewer", "verifier"] as const)(
  "a %s without a scratch folder gets a new one",
  async (role) => {
    const p = await place(scratch().reopen(owner(role)));
    expect(p.cwd).toBe(checkout);
    expectConfined(p, folders());
    expect(await exists(p.confinement.tmp)).toBe(true);
    expect(opened).toEqual([[owner(role), [root, data], [root]]]);
  },
);

test("tmp replaced by a link is unlinked and made again", async () => {
  const p = await place(scratch().prepare(owner()));
  await rm(p.confinement.tmp, { recursive: true });
  await symlink(checkout, p.confinement.tmp);
  await place(scratch().reopen(owner()));
  expect((await lstat(p.confinement.tmp)).isDirectory()).toBe(true);
  expect(await exists(checkout)).toBe(true);
});

test("reopen restores the permissions of the scratch folder", async () => {
  const p = await place(scratch().prepare(owner()));
  await chmod(p.confinement.scratch, 0o000);
  await place(scratch().reopen(owner()));
  expect((await lstat(p.confinement.scratch)).mode & 0o777).toBe(0o700);
});

test.skipIf(asRoot)("reopen fails when tmp cannot be opened without following it", async () => {
  const p = await place(scratch().prepare(owner()));
  await chmod(p.confinement.tmp, 0o000);
  expect(await scratch().reopen(owner())).toMatchObject({
    ok: false,
    error: { code: "scratch-failed" },
  });
});

test("reopen still finds the folder after a deeper root was added", async () => {
  const first = await place(scratch().prepare(owner("reviewer")));
  roots = [root, join(root, "owner")];
  const again = await place(scratch().reopen(owner("reviewer")));
  expect(again.cwd).toBe(first.cwd);
  expect(await exists(home(join(root, "owner")))).toBe(false);
});

test("remove deletes the folder, and a second call is fine", async () => {
  await place(scratch().prepare(owner("reviewer")));
  await scratch().remove(ID);
  expect(await exists(folderOf())).toBe(false);
  await scratch().remove(ID);
  expect(logger.logs.filter((l) => l.level === "warn")).toEqual([]);
});

test.skipIf(asRoot)("a removal that fails is logged and resolves", async () => {
  await place(scratch().prepare(owner()));
  await chmod(home(), 0o555);
  await scratch().remove(ID);
  await chmod(home(), 0o755);
  expect(logger.logs).toContainEqual({
    level: "warn",
    msg: "session scratch not removed",
    fields: expect.objectContaining({ sessionId: ID }),
  });
});

test("Leftover of a crash", async () => {
  await place(scratch().prepare(owner("scout", ID)));
  await place(scratch().prepare(owner("scout", OTHER)));
  await scratch().sweep(async (id) => id === ID);
  expect(await readdir(home())).toEqual([ID]);
});

test("Two daemons share a projects root", async () => {
  const otherData = join(base, "other-data");
  await mkdir(otherData);
  await place(scratch({ dataDir: otherData }).prepare(owner()));
  await scratch().sweep(async () => false);
  expect(await exists(join(root, ".livespec", installationId(otherData), ID))).toBe(true);
});

test("sweep leaves a file and a link in the installation folder alone", async () => {
  await mkdir(home(), { recursive: true });
  await writeFile(join(home(), "note"), "x");
  await symlink(checkout, join(home(), "link"));
  await scratch().sweep(async () => false);
  expect((await readdir(home())).toSorted()).toEqual(["link", "note"]);
});

test.each([".livespec", "installation"])(
  "remove and sweep do not go through a linked %s folder",
  async (level) => {
    const elsewhere = join(base, "elsewhere");
    const target =
      level === ".livespec" ? join(elsewhere, installationId(data), ID) : join(elsewhere, ID);
    await mkdir(target, { recursive: true });
    if (level === ".livespec") await symlink(elsewhere, join(root, ".livespec"));
    else {
      await mkdir(join(root, ".livespec"));
      await symlink(elsewhere, home());
    }
    await scratch().remove(ID);
    await scratch().sweep(async () => false);
    expect(await exists(target)).toBe(true);
  },
);

test("a keep that rejects keeps that folder and goes on with the rest", async () => {
  await place(scratch().prepare(owner("scout", ID)));
  await place(scratch().prepare(owner("scout", OTHER)));
  await scratch().sweep(async (id) => {
    if (id === ID) throw new Error("no store");
    return false;
  });
  expect(await readdir(home())).toEqual([ID]);
});

test("remove and sweep resolve when roots rejects", async () => {
  const failing = scratch({ roots: async () => Promise.reject(new Error("no store")) });
  await failing.remove(ID);
  await failing.sweep(async () => false);
  expect(logger.logs.map((l) => l.level)).toEqual(["warn", "warn"]);
});

test("prepare replaces a leftover folder of the same session", async () => {
  const p = await place(scratch().prepare(owner()));
  await writeFile(join(p.confinement.scratch, "old"), "x");
  await place(scratch().prepare(owner()));
  expect(await readdir(folderOf())).toEqual(["tmp"]);
});

test("a reviewer whose checkout is now outside the roots is not resumed", async () => {
  await place(scratch().prepare(owner("reviewer")));
  const outside = join(base, "outside");
  await mkdir(outside);
  expect((await scratch().reopen({ ...owner("reviewer"), cwd: outside })).ok).toBe(false);
});

test.each(["scout", "reviewer"] as const)(
  "a %s whose checkout is gone is not resumed",
  async (role) => {
    await place(scratch().prepare(owner(role)));
    await rm(checkout, { recursive: true });
    opened = [];
    expect(await scratch().reopen(owner(role))).toMatchObject({
      ok: false,
      error: { code: "scratch-failed", message: "the checkout is missing" },
    });
    expect(opened).toEqual([]);
  },
);

test.skipIf(asRoot)("a failure after the folder was made leaves no folder", async () => {
  await place(scratch().prepare(owner("scout", OTHER)));
  // New folders get no permissions at all, so `tmp` cannot be opened.
  const umask = process.umask(0o777);
  const r = await scratch()
    .prepare(owner())
    .finally(() => process.umask(umask));
  expect(r.ok).toBe(false);
  expect(await readdir(home())).toEqual([OTHER]);
});

test.skipIf(asRoot).each([0o500, 0o000])(
  "remove deletes a folder the agent closed to %d",
  async (mode) => {
    const p = await place(scratch().prepare(owner()));
    await chmod(p.confinement.scratch, mode);
    await scratch().remove(ID);
    expect(await readdir(home())).toEqual([]);
  },
);

test.skipIf(process.platform !== "darwin" || asRoot)(
  "a removal that stops halfway has left the session's path, and the sweep finishes it",
  async () => {
    const p = await place(scratch().prepare(owner()));
    const shut = join(p.confinement.tmp, "shut");
    await mkdir(shut);
    expect(Bun.spawnSync(["/bin/chmod", "+a", "everyone deny list", shut]).exitCode).toBe(0);

    await scratch().remove(ID);

    const left = await readdir(home());
    expect(left).toEqual([expect.stringMatching(new RegExp(`^\\.removing-${ID}-`))]);
    expect(logger.logs).toContainEqual(
      expect.objectContaining({ level: "warn", msg: "session scratch not removed" }),
    );
    Bun.spawnSync(["/bin/chmod", "-N", join(home(), left[0] ?? "", "tmp/shut")]);
    await scratch().sweep(async () => true);
    expect(await readdir(home())).toEqual([]);
  },
);

test("sweep removes a half-removed folder without asking about its session", async () => {
  await mkdir(join(home(), `.removing-${ID}-0a1b2c3d`, "tmp"), { recursive: true });
  await symlink(checkout, join(home(), `.removing-${ID}-link`));
  const asked: SessionId[] = [];
  await scratch().sweep(async (id) => {
    asked.push(id);
    return true;
  });
  expect(await readdir(home())).toEqual([`.removing-${ID}-link`]);
  expect(asked).toEqual([]);
  expect(await exists(checkout)).toBe(true);
});

test("removal while files are still being written into the folder resolves", async () => {
  const p = await place(scratch().prepare(owner()));
  const started = Promise.withResolvers<void>();
  // Writes until the folder has left its path.
  const writing = (async () => {
    for (let i = 0; ; i += 1) {
      await writeFile(join(p.confinement.tmp, `f${i}`), "x");
      if (i === 20) started.resolve();
    }
  })().catch(() => started.resolve());
  await started.promise;
  await scratch().remove(ID);
  expect(logger.logs.filter((l) => l.msg === "session scratch not removed")).toEqual([]);
  await writing;
  await scratch().sweep(async () => true);
  expect(await readdir(home())).toEqual([]);
});

/** A projects root reached through a link, holding the checkout; `redirect` leads it elsewhere. */
async function linkedRoot() {
  const via = join(base, "link");
  const elsewhere = join(base, "elsewhere");
  await mkdir(join(elsewhere, "owner/repo"), { recursive: true });
  await symlink(root, via);
  roots = [via];
  checkout = join(via, "owner/repo");
  return {
    via,
    elsewhere,
    redirect: async () => {
      await rm(via);
      await symlink(elsewhere, via);
    },
  };
}

const MOVED = {
  ok: false,
  error: {
    code: "scratch-failed",
    message: "a projects root now leads elsewhere; restart livespec",
  },
};

test.each(["prepare", "reopen"] as const)("%s refuses a redirected root", async (method) => {
  const linked = await linkedRoot();
  const s = scratch();
  await place(s.prepare(owner()));
  await linked.redirect();
  expect(await s[method](owner("scout", OTHER))).toMatchObject(MOVED);
  expect(await exists(join(linked.elsewhere, ".livespec"))).toBe(false);
});

test("a root that is gone counts as moved", async () => {
  const gone = join(base, "old");
  await mkdir(gone);
  roots = [root, gone];
  const s = scratch();
  await place(s.prepare(owner()));
  await rm(gone, { recursive: true });
  expect(await s.prepare(owner())).toMatchObject(MOVED);
});

test("a redirected data directory is refused", async () => {
  const via = join(base, "data-link");
  await symlink(data, via);
  await mkdir(join(base, "other-data"));
  const s = scratch({ dataDir: via });
  await place(s.prepare(owner()));
  await rm(via);
  await symlink(join(base, "other-data"), via);
  expect(await s.prepare(owner())).toMatchObject({
    ok: false,
    error: { message: "the data directory now leads elsewhere; restart livespec" },
  });
});

test("a root added later is locked too", async () => {
  const s = scratch();
  await place(s.prepare(owner()));
  const added = join(base, "added");
  await mkdir(added);
  roots = [root, added];
  const p = await place(s.prepare(owner()));
  expect(p.confinement.lockedPaths).toEqual([root, added, data]);
});

test("remove and sweep leave a redirected root alone and say so", async () => {
  const linked = await linkedRoot();
  const s = scratch();
  await place(s.prepare(owner()));
  const planted = join(home(linked.elsewhere), ID);
  await mkdir(planted, { recursive: true });
  await linked.redirect();
  await s.remove(ID);
  await s.sweep(async () => false);
  expect(await exists(planted)).toBe(true);
  expect(logger.logs.filter((l) => l.level === "warn").map((l) => l.msg)).toEqual([
    "session scratch not removed",
    "session scratch not swept",
  ]);
});
