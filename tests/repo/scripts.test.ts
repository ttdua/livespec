import { expect, test } from "bun:test";
import { readJson, packageJson } from "./helpers";

test("check runs every step in order and stops at the first failure", async () => {
  const pkg = await readJson("package.json", packageJson);
  expect(pkg.scripts?.check).toBe(
    "bun run typecheck && bun run lint && bun run format:check && bun run test && bun run build",
  );
});

test("warnings fail lint and web typecheck", async () => {
  const root = await readJson("package.json", packageJson);
  const web = await readJson("apps/web/package.json", packageJson);
  expect(root.scripts?.lint).toContain("--deny-warnings");
  expect(web.scripts?.typecheck).toContain("--fail-on-warnings");
});

test("typecheck covers the TypeScript outside the root project", async () => {
  const root = await readJson("package.json", packageJson);
  for (const project of ["scripts/design", "crates/pi-acp"]) {
    expect(root.scripts?.typecheck).toContain(`tsc -p ${project}`);
  }
});
