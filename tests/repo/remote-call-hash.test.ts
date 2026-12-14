import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";
import {
  bundledRemoteFiles,
  kitHash,
  listRemoteFiles,
  remoteFileMap,
} from "../../apps/web/remote-files-plugin.ts";
import * as v from "valibot";
import { ROOT } from "./helpers.ts";

const kitHashModule = v.object({
  hash: v.pipe(v.function(), v.args(v.tuple([v.string()])), v.returns(v.string())),
});

const WEB = resolve(ROOT, "apps/web");
const KIT_HASH = resolve(
  Bun.resolveSync("@sveltejs/kit/package.json", WEB),
  "../src/utils/hash.js",
);

describe("remote id hash", () => {
  test("matches SvelteKit's utils/hash.js for every remote file", async () => {
    const kit = v.parse(kitHashModule, await import(KIT_HASH));
    const files = [...listRemoteFiles(WEB), "src/a.remote.ts", "", "é/ü.remote.ts"];
    for (const file of files) expect(kitHash(file)).toBe(kit.hash(file));
  });

  test("maps projects.remote.ts to the id kit emits", () => {
    expect(kitHash("src/lib/features/projects/remote/projects.remote.ts")).toBe("1xjmzv3");
    expect(remoteFileMap(listRemoteFiles(WEB))["1xjmzv3"]).toBe(
      "src/lib/features/projects/remote/projects.remote.ts",
    );
  });

  test("a build maps only the remote files in its bundle", () => {
    const ids = [
      `${WEB}/src/lib/features/projects/remote/projects.remote.ts`,
      `${WEB}/src/lib/features/projects/remote/projects.remote.ts?v=1`,
      `${WEB}/src/lib/features/shell/remote/attention.remote.ts`,
      `${WEB}/src/hooks.server.ts`,
      `${ROOT}/node_modules/pkg/x.remote.ts`,
      "\0virtual:livespec/remote-files",
    ];
    expect(bundledRemoteFiles(WEB, ids)).toEqual([
      "src/lib/features/projects/remote/projects.remote.ts",
      "src/lib/features/shell/remote/attention.remote.ts",
    ]);
  });

  test("a duplicate hash fails the build", () => {
    const collide = () => "same";
    expect(() => remoteFileMap(["src/a.remote.ts", "src/b.remote.ts"], collide)).toThrow(
      /src\/a.remote.ts and src\/b.remote.ts share the hash same/,
    );
    expect(() => remoteFileMap(["src/a.remote.ts", "src/b.remote.ts"])).not.toThrow();
  });
});
