import { afterEach, beforeEach, expect, test } from "bun:test";
import {
  chmod,
  link,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  realpath,
  rename,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { domainError, err, ok, type SessionId, type SessionRole } from "@livespec/contracts";
import { isLockingConfinement } from "../../src/sandbox/confinement.ts";
import { installationId } from "../../src/scratch/paths.ts";
import { removeTree } from "../../src/scratch/remove-tree.ts";
import {
  createSessionScratch,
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
let copies: [string, string][];
let logger: ReturnType<typeof recordingLogger>;

const ID = "0b9f6a52-1111-4222-8333-944445555666" as SessionId;
const OTHER = "0b9f6a52-1111-4222-8333-944445555667" as SessionId;

/** The parts of a git folder that make git take it as the repository. */
const fakeCopy = async (to: string) => {
  for (const name of ["info", "objects", "refs"]) {
    await mkdir(join(to, ".git", name), { recursive: true });
  }
  await writeFile(join(to, ".git/HEAD"), "ref: refs/heads/main\n");
};

const owner = (role: SessionRole = "scout", id = ID) => ({ id, role, cwd: checkout });

const scratch = (over: Partial<SessionScratchDeps> = {}) =>
  createSessionScratch({
    roots: async () => roots,
    dataDir: data,
    copyCheckout: async (from, to) => {
      copies.push([from, to]);
      await fakeCopy(to);
      return ok(undefined);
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

const expectConfined = (p: ScratchPlace) => {
  expect(isLockingConfinement(p.confinement)).toBe(true);
  expect(p.confinement).toEqual({
    lockedPaths: [root, data],
    scratch: folderOf(),
    tmp: join(folderOf(), "tmp"),
    writablePaths: [],
    writableFiles: [],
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
  copies = [];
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
  expect(copies).toEqual([]);
});

test.each(["reviewer", "verifier"] as const)("a %s works in a copy", async (role) => {
  const p = await place(scratch().prepare(owner(role)));
  expect(p.cwd).toBe(join(folderOf(), "work"));
  expectConfined(p);
  expect(copies).toEqual([[checkout, p.cwd]]);
  expect(logger.logs).toContainEqual(
    expect.objectContaining({ level: "info", msg: "working copy made" }),
  );
});

test("the copy gets the real checkout", async () => {
  await symlink(checkout, join(base, "linked"));
  await place(scratch().prepare({ id: ID, role: "reviewer", cwd: join(base, "linked") }));
  expect(copies[0]?.[0]).toBe(checkout);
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

test("a failing copy fails with its message and leaves no folder", async () => {
  const failing = scratch({
    copyCheckout: async (_from, to) => {
      await mkdir(to);
      return err(domainError("failed", "copy of the checkout failed at clone"));
    },
  });
  expect(await failing.prepare(owner("reviewer"))).toEqual({
    ok: false,
    error: { code: "scratch-failed", message: "copy of the checkout failed at clone" },
  });
  expect(await exists(folderOf())).toBe(false);
});

test("a copy that rejects fails and leaves no folder", async () => {
  const failing = scratch({
    copyCheckout: async () => {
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

test("Same copy after a restart", async () => {
  const first = await place(scratch().prepare(owner("reviewer")));
  copies = [];
  const again = await place(scratch().reopen(owner("reviewer")));
  expect(again).toEqual(first);
  expectConfined(again);
  expect(copies).toEqual([]);
});

test("Session from before the upgrade", async () => {
  const p = await place(scratch().reopen(owner("scout")));
  expect(p.cwd).toBe(checkout);
  expectConfined(p);
  expect(await exists(p.confinement.tmp)).toBe(true);
});

test("Missing copy", async () => {
  expect((await scratch().reopen(owner("reviewer"))).ok).toBe(false);
  expect(await exists(folderOf())).toBe(false);

  await place(scratch().prepare(owner("reviewer")));
  await rm(join(folderOf(), "work"), { recursive: true });
  copies = [];
  expect((await scratch().reopen(owner("reviewer"))).ok).toBe(false);
  expect(copies).toEqual([]);
});

/** Moves `path` away and puts a link to the real thing of that name in its place. */
const linkAway = async (path: string) => {
  const moved = join(base, "moved");
  await rename(path, moved);
  await symlink(moved, path);
};

test.each<[string, (work: string) => Promise<unknown>]>([
  ["work a link", linkAway],
  ["work/.git a link", (work) => linkAway(join(work, ".git"))],
  [
    "work/.git a file",
    async (work) => {
      await rm(join(work, ".git"), { recursive: true });
      await writeFile(join(work, ".git"), `gitdir: ${checkout}/.git`);
    },
  ],
  ["work/.git/info a link", (work) => linkAway(join(work, ".git/info"))],
  [
    "work/.git/info/exclude a link",
    (work) => symlink(join(checkout, "exclude"), join(work, ".git/info/exclude")),
  ],
  [
    "work/.git/info/exclude a hard link",
    async (work) => {
      await writeFile(join(checkout, "exclude"), "");
      await link(join(checkout, "exclude"), join(work, ".git/info/exclude"));
    },
  ],
  ["work/.git/info/exclude a folder", (work) => mkdir(join(work, ".git/info/exclude"))],
  ["work/.git/commondir present", (work) => writeFile(join(work, ".git/commondir"), "../..")],
])("Copy replaced by a link: %s", async (_case, tamper) => {
  const p = await place(scratch().prepare(owner("reviewer")));
  await tamper(p.cwd);
  expect(await scratch().reopen(owner("reviewer"))).toMatchObject({
    ok: false,
    error: { code: "scratch-failed" },
  });
});

test("a real exclude file is accepted", async () => {
  const p = await place(scratch().prepare(owner("verifier")));
  await writeFile(join(p.cwd, ".git/info/exclude"), "x\n");
  expect((await scratch().reopen(owner("verifier"))).ok).toBe(true);
});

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

test("a reviewer is resumed after its checkout was removed", async () => {
  const first = await place(scratch().prepare(owner("reviewer")));
  await rm(checkout, { recursive: true });
  expect(await place(scratch().reopen(owner("reviewer")))).toEqual(first);
});

test("prepare replaces a leftover folder of the same session", async () => {
  const p = await place(scratch().prepare(owner()));
  await writeFile(join(p.confinement.scratch, "old"), "x");
  await place(scratch().prepare(owner()));
  expect(await readdir(folderOf())).toEqual(["tmp"]);
});

test.each<[string, (git: string) => Promise<unknown>]>([
  ["HEAD missing", (git) => rm(join(git, "HEAD"))],
  ["HEAD not a ref or commit", (git) => writeFile(join(git, "HEAD"), "junk")],
  ["objects missing", (git) => rm(join(git, "objects"), { recursive: true })],
])("a copy git would not take as its own is refused: %s", async (_case, tamper) => {
  const p = await place(scratch().prepare(owner("reviewer")));
  await tamper(join(p.cwd, ".git"));
  expect((await scratch().reopen(owner("reviewer"))).ok).toBe(false);
});

test.skipIf(asRoot).each<[string, string]>([
  ["HEAD unreadable", "HEAD"],
  ["refs closed", "refs"],
])("a copy the daemon cannot read is refused: %s", async (_case, name) => {
  const p = await place(scratch().prepare(owner("reviewer")));
  await chmod(join(p.cwd, ".git", name), 0o000);
  expect((await scratch().reopen(owner("reviewer"))).ok).toBe(false);
});

test("a detached HEAD is accepted", async () => {
  const p = await place(scratch().prepare(owner("reviewer")));
  await writeFile(join(p.cwd, ".git/HEAD"), `${"a1".repeat(20)}\n`);
  expect((await scratch().reopen(owner("reviewer"))).ok).toBe(true);
});

test("a reviewer whose checkout is now outside the roots is not resumed", async () => {
  await place(scratch().prepare(owner("reviewer")));
  const outside = join(base, "outside");
  await mkdir(outside);
  expect((await scratch().reopen({ id: ID, role: "reviewer", cwd: outside })).ok).toBe(false);
});

test("a scout whose checkout is gone is not resumed", async () => {
  await place(scratch().prepare(owner()));
  await rm(checkout, { recursive: true });
  expect(await scratch().reopen(owner())).toMatchObject({
    ok: false,
    error: { code: "scratch-failed", message: "the checkout is missing" },
  });
});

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
