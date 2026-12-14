import { expect, test } from "bun:test";
import type { Connection } from "@livespec/forge";
import { cloneUrl } from "../../../apps/web/src/lib/features/projects/server/clone-url.ts";

const base = { user: "u", connectedAt: new Date(0) };

test("GitHub clone URL", () => {
  const c: Connection = {
    ...base,
    ref: "github:github.com:u",
    forge: "github",
    host: "github.com",
  };
  expect(cloneUrl(c, { owner: "acme", name: "api" })).toBe("https://github.com/acme/api.git");
});

test("Gitea clone URL uses the base URL", () => {
  const c: Connection = {
    ...base,
    ref: "gitea:git.example:3000:l",
    forge: "gitea",
    host: "git.example:3000",
    baseUrl: "https://git.example:3000",
  };
  expect(cloneUrl(c, { owner: "acme", name: "api" })).toBe("https://git.example:3000/acme/api.git");
});
