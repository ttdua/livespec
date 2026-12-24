import { expect, test } from "bun:test";
import { sandboxOf } from "../../../apps/web/src/lib/server/composition/wire-sessions.ts";

test.each<[string, Record<string, string>]>([
  ["names another folder", { HOME: "/other", PATH: "" }],
  ["is missing", { PATH: "" }],
])("no read-only role runs when HOME %s", async (_case, env) => {
  expect(await sandboxOf("/nowhere/data", env, "/home/u").check()).toEqual({
    ok: false,
    reason: "HOME does not name the user's home folder",
  });
});

test("a HOME that names the home folder leaves the host's sandbox in place", async () => {
  const sandbox = sandboxOf("/nowhere/data", { HOME: "/home/u/", PATH: "" }, "/home/u");
  expect(await sandbox.check()).toEqual({ ok: false, reason: "nono is not installed" });
});
