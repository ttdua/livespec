import { expect, test } from "bun:test";
import { type PackageJson, readJson } from "./helpers";

test("check runs every step in order and stops at the first failure", async () => {
  const pkg = await readJson<PackageJson>("package.json");
  expect(pkg.scripts?.check).toBe(
    "bun run typecheck && bun run lint && bun run format:check && bun run test && bun run build",
  );
});

test("warnings fail lint and web typecheck", async () => {
  const root = await readJson<PackageJson>("package.json");
  const web = await readJson<PackageJson>("apps/web/package.json");
  expect(root.scripts?.lint).toContain("--deny-warnings");
  expect(web.scripts?.typecheck).toContain("--fail-on-warnings");
});
