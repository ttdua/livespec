import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ConfigError, createConfigFileStore, createConfigSettings } from "@livespec/config";
import { createTestConfigSettings } from "@livespec/config/testing";
import {
  appConfigView,
  configPatchOf,
  saveAppConfig,
} from "../../../apps/web/src/lib/features/settings/server/app-config.service.ts";

const DSN = "https://key@errors.example/1";

test("the view holds only the five fields and no DSN value", async () => {
  const { settings } = createTestConfigSettings({ file: `[telemetry]\ndsn = "${DSN}"\n` });
  const view = await appConfigView(settings);
  expect(view.status).toBe("ok");
  if (view.status !== "ok") return;
  expect(Object.keys(view.fields)).toEqual([
    "_dsn",
    "environment",
    "tracesSampleRate",
    "logs",
    "level",
  ]);
  expect(view.fields._dsn).toMatchObject({ secret: true, set: true });
  expect(JSON.stringify(view)).not.toContain("key@errors");
});

test("a malformed file gives the config.toml message", async () => {
  const { settings } = createTestConfigSettings({ file: "[log\n" });
  const view = await appConfigView(settings);
  expect(view.status === "unreadable" && view.message).toMatch(/^config\.toml:/);
});

async function fields(file = "", env: Record<string, string> = {}) {
  const made = createTestConfigSettings({ file, env });
  const view = await appConfigView(made.settings);
  if (view.status !== "ok") throw new Error("unreadable");
  return { ...made, fields: view.fields };
}

test("patch building: empty _dsn omitted, clearDsn removes, logs maps to boolean", async () => {
  const { fields: f } = await fields();
  expect(configPatchOf({ _dsn: "" }, f)).toEqual({});
  expect(configPatchOf({ _dsn: "", clearDsn: true }, f)).toEqual({ _dsn: null });
  expect(configPatchOf({ _dsn: DSN }, f)).toEqual({ _dsn: DSN });
  expect(configPatchOf({ logs: "false", level: "warn", tracesSampleRate: 0.5 }, f)).toEqual({
    logs: false,
    level: "warn",
    tracesSampleRate: 0.5,
  });
});

test("empty environment: from file → null, from default → omitted", async () => {
  const fromFile = await fields('[telemetry]\nenvironment = "prod"\n');
  expect(configPatchOf({ environment: "" }, fromFile.fields)).toEqual({ environment: null });
  const fromDefault = await fields();
  expect(configPatchOf({ environment: "" }, fromDefault.fields)).toEqual({});
});

test("saving writes the file and returns the new view", async () => {
  const { settings, store } = await fields();
  const saved = await saveAppConfig(settings, { level: "warn", _dsn: DSN });
  expect(saved.ok).toBe(true);
  expect(store.text()).toContain('level = "warn"');
  expect(JSON.stringify(saved)).not.toContain("key@errors");
});

test("an unchanged read-only field passes through, a changed one is refused on its field", async () => {
  const { settings, store } = await fields("", { LIVESPEC_LOG_LEVEL: "debug" });
  const same = await saveAppConfig(settings, { level: "debug", tracesSampleRate: 0.5 });
  expect(same.ok).toBe(true);
  expect(store.text()).toContain("traces_sample_rate = 0.5");
  const tampered = await saveAppConfig(settings, { level: "warn" });
  expect(tampered).toEqual({
    ok: false,
    error: [{ path: ["level"], message: "is set by env and cannot be changed here" }],
  });
});

test("a range refusal comes back on its field", async () => {
  const { settings } = await fields();
  const refused = await saveAppConfig(settings, { tracesSampleRate: 2 });
  expect(refused.ok === false && refused.error[0]?.path).toEqual(["tracesSampleRate"]);
});

test("a malformed file on save is a form-level issue", async () => {
  const { settings } = createTestConfigSettings({ file: "[log\n" });
  const refused = await saveAppConfig(settings, { level: "warn" });
  expect(refused.ok === false && refused.error[0]?.path).toEqual([]);
});

test("a ConfigError thrown by writeSettings is a form-level config.toml issue", async () => {
  const { settings } = createTestConfigSettings();
  const corrupted = {
    ...settings,
    writeSettings: async () => {
      throw new ConfigError([{ source: "config.toml", path: "", message: "is not valid TOML" }]);
    },
  };
  const refused = await saveAppConfig(corrupted, { level: "warn" });
  expect(refused).toEqual({
    ok: false,
    error: [{ path: [], message: "config.toml: is not valid TOML" }],
  });
});

test("a save with a new _dsn succeeds against a config.toml and never echoes it", async () => {
  const dir = await mkdtemp(join(tmpdir(), "livespec-config-"));
  try {
    const path = join(dir, "config.toml");
    await writeFile(path, "");
    const settings = createConfigSettings({
      input: { argv: [], env: { LIVESPEC_DATA_DIR: dir }, platform: "linux", home: dir },
      store: createConfigFileStore(path),
    });
    const saved = await saveAppConfig(settings, { _dsn: DSN });
    expect(saved.ok).toBe(true);
    expect(JSON.stringify(saved)).not.toContain("key@errors");
    expect(await readFile(path, "utf8")).toContain(DSN);
    const view = await appConfigView(settings);
    expect(view.status === "ok" && view.fields._dsn).toMatchObject({ secret: true, set: true });
    expect(JSON.stringify(view)).not.toContain("key@errors");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
