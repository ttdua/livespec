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

test("reopen restores the permissions the agent took away", async () => {
  const p = await place(scratch().prepare(owner()));
  await chmod(p.confinement.tmp, 0o000);
  await chmod(p.confinement.scratch, 0o000);
  await place(scratch().reopen(owner()));
  expect((await lstat(p.confinement.tmp)).mode & 0o777).toBe(0o700);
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

test("a removal that fails is logged and resolves", async () => {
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
  ["HEAD unreadable", (git) => chmod(join(git, "HEAD"), 0o000)],
  ["objects missing", (git) => rm(join(git, "objects"), { recursive: true })],
  ["refs closed", (git) => chmod(join(git, "refs"), 0o000)],
])("a copy git would not take as its own is refused: %s", async (_case, tamper) => {
  const p = await place(scratch().prepare(owner("reviewer")));
  await tamper(join(p.cwd, ".git"));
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
