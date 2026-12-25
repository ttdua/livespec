import { expect, test } from "bun:test";
import type { Logger } from "@livespec/contracts";
import { sandboxOf } from "../../../apps/web/src/lib/server/composition/wire-sessions.ts";

const silent: Logger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
  child: () => silent,
};

test.each<[string, Record<string, string>, string]>([
  ["names another folder", { HOME: "/other", PATH: "" }, "/home/u"],
  ["is missing", { PATH: "" }, "/home/u"],
  ["is empty", { HOME: "", PATH: "" }, process.cwd()],
  ["is relative", { HOME: ".", PATH: "" }, process.cwd()],
])("no read-only role runs when HOME %s", async (_case, env, home) => {
  expect(await sandboxOf("/nowhere/data", env, home, silent).check()).toEqual({
    ok: false,
    reason: "HOME does not name the user's home folder",
  });
});

test("a HOME that names the home folder leaves the host's sandbox in place", async () => {
  const sandbox = sandboxOf("/nowhere/data", { HOME: "/home/u/", PATH: "" }, "/home/u", silent);
  expect(await sandbox.check()).toEqual({ ok: false, reason: "nono is not installed" });
});
