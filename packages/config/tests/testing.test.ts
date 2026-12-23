import { expect, test } from "bun:test";
import { ConfigError } from "../src/errors.ts";
import { createMemoryConfigFileStore, createTestConfigSettings, testAppConfig } from "./testing.ts";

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

test("createTestConfigSettings reads sources and writes the file", async () => {
  const { settings, store } = createTestConfigSettings({
    env: { LIVESPEC_LOG_LEVEL: "debug" },
    argv: ["--port", "5003"],
    file: "[telemetry]\nlogs = false\n",
  });
  const view = await settings.readSettingsView();
  expect(view.level).toMatchObject({ source: "env", value: "debug" });
  expect(view.port).toMatchObject({ source: "argv", value: 5003 });
  expect(view.logs).toMatchObject({ source: "file", value: false });
  const written = await settings.writeSettings({ tracesSampleRate: 0.5 });
  expect(written.ok).toBe(true);
  expect(store.text()).toContain("traces_sample_rate = 0.5");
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
