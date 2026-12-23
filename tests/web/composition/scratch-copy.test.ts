import { afterEach, beforeEach, expect, test } from "bun:test";
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rename,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { idOf } from "@livespec/contracts";
import { createCheckoutCopier, GitCli } from "@livespec/repo-git";
import { createSessionScratch } from "@livespec/session-pool/server";

const ENV = {
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "Test",
  GIT_AUTHOR_EMAIL: "test@example.com",
  GIT_COMMITTER_NAME: "Test",
  GIT_COMMITTER_EMAIL: "test@example.com",
};
const silent = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
  child: () => silent,
};

let base: string;
let checkout: string;

function git(cwd: string, ...args: string[]): string {
  const proc = Bun.spawnSync(["git", ...args], {
    cwd,
    env: { PATH: process.env.PATH ?? "", HOME: base, ...ENV },
  });
  if (proc.exitCode !== 0) throw new Error(proc.stderr.toString());
  return proc.stdout.toString();
}

beforeEach(async () => {
  base = await realpath(await mkdtemp(join(tmpdir(), "scratch-copy-")));
  checkout = join(base, "projects/owner/repo");
  await mkdir(checkout, { recursive: true });
  await mkdir(join(base, "data"));
  git(checkout, "init", "-q", "-b", "main");
  await writeFile(join(checkout, "README.md"), "one\n");
  git(checkout, "add", ".");
  git(checkout, "commit", "-q", "-m", "one");
});
afterEach(() => rm(base, { recursive: true, force: true }));

const reviewer = () => ({
  id: idOf("session", "0b9f6a52-1111-4222-8333-944445555666"),
  role: "reviewer" as const,
  cwd: checkout,
});

async function prepared() {
  const copier = createCheckoutCopier({ exec: { env: ENV } });
  const scratch = createSessionScratch({
    roots: async () => [join(base, "projects")],
    dataDir: join(base, "data"),
    copyCheckout: (from, to) => copier.copy(from, to),
    logger: silent,
  });
  const made = await scratch.prepare(reviewer());
  if (!made.ok) throw new Error(made.error.message);
  return { scratch, work: made.value.cwd };
}

const state = async () => ({
  head: git(checkout, "rev-parse", "HEAD"),
  status: git(checkout, "status", "--porcelain=v1", "--ignored"),
  exclude: await readFile(join(checkout, ".git/info/exclude"), "utf8"),
});

test("a reviewer's copy takes commits and excludes, and keeps them across a reopen", async () => {
  const before = await state();
  const { scratch, work } = await prepared();
  await writeFile(join(work, "fix.txt"), "fix\n");
  git(work, "add", "fix.txt");
  git(work, "commit", "-q", "-m", "fix");
  const commit = git(work, "rev-parse", "HEAD");

  const reopened = await scratch.reopen(reviewer());

  expect(reopened).toMatchObject({ ok: true, value: { cwd: work } });
  expect(git(work, "rev-parse", "HEAD")).toBe(commit);
  const added = await new GitCli({ env: ENV }).addExcludes(work, [".pi/skills/"]);
  expect(added.ok).toBe(true);
  expect(await readFile(join(work, ".git/info/exclude"), "utf8")).toContain(".pi/skills/\n");
  expect(await state()).toEqual(before);
});

test.each(["", ".git"])("a copy whose work/%s became a link is refused", async (part) => {
  const before = await state();
  const { scratch, work } = await prepared();
  const replaced = join(work, part);
  await rename(replaced, join(base, "moved-away"));
  await symlink(join(checkout, part), replaced);

  expect(await scratch.reopen(reviewer())).toMatchObject({
    ok: false,
    error: { code: "scratch-failed" },
  });
  expect(await state()).toEqual(before);
});
