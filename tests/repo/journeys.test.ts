import { expect, test } from "bun:test";
import { type PackageJson, readJson } from "./helpers";

const PINNED = {
  e2e: "0.26.1",
  "@e2e-dev/web": "0.17.2",
  "@e2e-dev/lightpanda": "0.0.3",
  ai: "7.1.4",
  "@ai-sdk/openai-compatible": "3.0.104",
};

test("e2e Army dependencies are exact-pinned dev dependencies", async () => {
  const pkg = await readJson<PackageJson>("package.json");
  for (const [name, version] of Object.entries(PINNED)) {
    expect({ name, version: pkg.devDependencies?.[name] }).toEqual({ name, version });
  }
});

test("playwright is not added as a dependency", async () => {
  const pkg = await readJson<PackageJson>("package.json");
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  expect(deps.playwright).toBeUndefined();
});

test("journey scripts create the data dir before running e2e", async () => {
  const pkg = await readJson<PackageJson>("package.json");
  expect(pkg.scripts?.["test:journeys"]).toBe(
    "mkdir -p .e2e/data && LIVESPEC_DATA_DIR=$PWD/.e2e/data e2e run",
  );
  expect(pkg.scripts?.["test:journeys:replay"]).toBe(
    "mkdir -p .e2e/data && CI=1 LIVESPEC_DATA_DIR=$PWD/.e2e/data e2e run",
  );
});
