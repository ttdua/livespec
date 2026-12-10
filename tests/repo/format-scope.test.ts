import { expect, test } from "bun:test";
import { readJson } from "./helpers";

test("format check ignores docs, openspec and the license", async () => {
  const cfg = await readJson<{ ignorePatterns: string[] }>(".oxfmtrc.json");
  expect(cfg.ignorePatterns).toContain("docs/**");
  expect(cfg.ignorePatterns).toContain("openspec/**");
  expect(cfg.ignorePatterns).toContain("LICENSE.md");
});

test("format check ignores the remote file fixtures", async () => {
  const cfg = await readJson<{ ignorePatterns: string[] }>(".oxfmtrc.json");
  expect(cfg.ignorePatterns).toContain("tests/repo/fixtures/remote-files/**");
});
