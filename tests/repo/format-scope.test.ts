import { expect, test } from "bun:test";
import * as v from "valibot";
import { readJson } from "./helpers";

const formatConfig = v.object({ ignorePatterns: v.array(v.string()) });

test("format check ignores docs, openspec and the license", async () => {
  const cfg = await readJson(".oxfmtrc.json", formatConfig);
  expect(cfg.ignorePatterns).toContain("docs/**");
  expect(cfg.ignorePatterns).toContain("openspec/**");
  expect(cfg.ignorePatterns).toContain("LICENSE.md");
});

test("format check ignores the remote file fixtures", async () => {
  const cfg = await readJson(".oxfmtrc.json", formatConfig);
  expect(cfg.ignorePatterns).toContain("tests/repo/fixtures/remote-files/**");
});
