import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import * as fs from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SessionId } from "@livespec/contracts";
import { removeSessionFolder } from "../../src/scratch/removal.ts";

const ID = "0b9f6a52-1111-4222-8333-944445555666" as SessionId;

let home: string;

beforeEach(async () => {
  home = await fs.realpath(await fs.mkdtemp(join(tmpdir(), "removal-")));
});
afterEach(async () => {
  await fs.rm(home, { recursive: true, force: true });
});

test("a refused mode change does not stop a removal the rename allows", async () => {
  await fs.mkdir(join(home, ID));
  const refused = spyOn(fs, "chmod").mockRejectedValue(
    Object.assign(new Error("refused"), { code: "EPERM" }),
  );
  try {
    await removeSessionFolder(home, ID);
    expect(refused).toHaveBeenCalled();
  } finally {
    refused.mockRestore();
  }
  expect(await fs.readdir(home)).toEqual([]);
});
