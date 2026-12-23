import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSourceFetcher } from "../../../src/adapters/fetch/index.ts";

let dir: string;
let home: string;
let outside: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "skills-roots-"));
  home = join(dir, "home");
  outside = join(dir, "outside");
  await mkdir(join(home, "s/a"), { recursive: true });
  await mkdir(outside, { recursive: true });
  await writeFile(join(home, "s/a/SKILL.md"), "x");
  await writeFile(join(outside, "SKILL.md"), "y");
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const fetcher = () => createSourceFetcher({ folderRoots: [home] });
const folder = (path: string) => fetcher().fetch({ kind: "folder", path });

const REFUSED = {
  code: "invalid-source",
  message: "folder must be inside an allowed folder",
  details: { reason: "outside-roots" },
} as const;

const refusal = async (path: string) => {
  const r = await folder(path);
  return r.ok
    ? undefined
    : { code: r.error.code, message: r.error.message, details: r.error.details };
};

describe("folder roots", () => {
  test("a folder outside the roots is refused", async () => {
    expect(await refusal(outside)).toEqual(REFUSED);
  });

  test("a symlink inside the home folder that points outside is refused", async () => {
    await symlink(outside, join(home, "link"));
    expect(await refusal(join(home, "link"))).toEqual(REFUSED);
  });

  test("a folder inside the roots is read", async () => {
    const r = await folder(join(home, "s/a"));
    expect(r.ok && r.value.files.map((f) => f.path)).toEqual(["SKILL.md"]);
  });

  test("a path escaping with .. is resolved and refused", async () => {
    // Raw string: join() would normalise the `..` before the fetcher sees it.
    expect(await refusal(`${home}/a/../../outside`)).toEqual(REFUSED);
  });

  test("a root prefix that is not a parent folder is refused", async () => {
    const u = join(dir, "u");
    const user2 = join(dir, "user2");
    await mkdir(u);
    await mkdir(user2);
    const r = await createSourceFetcher({ folderRoots: [u] }).fetch({
      kind: "folder",
      path: user2,
    });
    expect(!r.ok && r.error.code).toBe("invalid-source");
  });

  test("the home folder itself with a trailing slash is accepted", async () => {
    const r = await folder(`${home}/`);
    expect(r.ok && r.value.files.map((f) => f.path)).toEqual(["s/a/SKILL.md"]);
  });

  test("a missing folder inside the roots keeps not-found", async () => {
    const r = await folder(join(home, "nope"));
    expect(!r.ok && r.error.code).toBe("not-found");
  });

  test("without folderRoots any absolute folder is read", async () => {
    const r = await createSourceFetcher().fetch({ kind: "folder", path: outside });
    expect(r.ok).toBe(true);
  });
});
