import { expect, test } from "bun:test";
import { ConfigError } from "./errors.ts";
import { createMemoryConfigFileStore, testAppConfig } from "./testing.ts";

test("testAppConfig applies overrides over the defaults and freezes", () => {
  const config = testAppConfig({ server: { port: 4000 } });
  expect(config.server.port).toBe(4000);
  expect(config.server.open).toBe(true);
  expect(config.dataDir).toBe("/tmp/livespec-test");
  expect(config.log.level).toBe("info");
  expect(Object.isFrozen(config)).toBe(true);
  expect(Object.isFrozen(config.server)).toBe(true);
});

test("testAppConfig overrides forge.teaConfigPaths", () => {
  expect(testAppConfig({ forge: { teaConfigPaths: ["/t/tea.yml"] } }).forge.teaConfigPaths).toEqual(
    ["/t/tea.yml"],
  );
});

test("createMemoryConfigFileStore reads, writes and refuses invalid writes", async () => {
  const store = createMemoryConfigFileStore('[log]\nlevel = "warn"\n');
  expect(await store.read()).toEqual({ log: { level: "warn" } });
  await store.write({ log: { level: "error" } });
  expect(store.text()).toContain('level = "error"');
  const before = store.text();
  await expect(store.write({ log: { level: "loud" } })).rejects.toBeInstanceOf(ConfigError);
  expect(store.text()).toBe(before);
});
