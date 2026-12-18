import { expect, test } from "bun:test";
import { forgeUrl } from "../../../apps/web/src/lib/features/references/domain/forge-url.ts";

const github = { forge: "github", host: "github.com", owner: "o", name: "r" } as const;
const gitea = { forge: "gitea", host: "gitea.example", owner: "o", name: "r" } as const;

test("GitHub issue and PR", () => {
  expect(forgeUrl(github, "issue", 7)).toBe("https://github.com/o/r/issues/7");
  expect(forgeUrl(github, "pull-request", 30)).toBe("https://github.com/o/r/pull/30");
});
test("Gitea issue and PR", () => {
  expect(forgeUrl(gitea, "issue", 7)).toBe("https://gitea.example/o/r/issues/7");
  expect(forgeUrl(gitea, "pull-request", 30)).toBe("https://gitea.example/o/r/pulls/30");
});
