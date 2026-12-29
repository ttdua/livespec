import { describe, expect, test } from "bun:test";
import type { Result } from "@livespec/contracts";
import type { SettingsIssue } from "../../src/settings/types.ts";
import { createMemoryConfigFileStore } from "../testing.ts";
import { ConfigError } from "../../src/errors.ts";
import { SETTING_FIELDS } from "../../src/fields.ts";
import { createConfigSettings } from "../../src/settings/service.ts";

type Options = { argv?: string[]; env?: Record<string, string> };

function create(text = "", { argv = [], env = {} }: Options = {}) {
  const store = createMemoryConfigFileStore(text);
  const settings = createConfigSettings({
    input: { argv, env: { LIVESPEC_DATA_DIR: "/d", ...env }, platform: "linux", home: "/h" },
    store,
  });
  return { settings, store };
}

async function refusedIssues(
  promise: Promise<Result<unknown, readonly SettingsIssue[]>>,
): Promise<readonly SettingsIssue[]> {
  const result = await promise;
  if (result.ok) throw new Error("expected the write to be refused");
  return result.error;
}

const DSN = "https://a@e.example/1";

describe("settings service", () => {
  test("The mapping is complete and unique", async () => {
    const { settings } = create();
    const view = await settings.readSettingsView();
    expect(Object.keys(view)).toEqual([...SETTING_FIELDS]);
    expect(Object.values(view).map((entry) => [entry.field, entry.path])).toEqual([
      ["port", "server.port"],
      ["open", "server.open"],
      ["databasePath", "storage.database_path"],
      ["busyTimeoutMs", "storage.busy_timeout_ms"],
      ["_dsn", "telemetry.dsn"],
      ["environment", "telemetry.environment"],
      ["release", "telemetry.release"],
      ["tracesSampleRate", "telemetry.traces_sample_rate"],
      ["logs", "telemetry.logs"],
      ["level", "log.level"],
      ["teaConfig", "forge.tea_config"],
    ]);
    expect(
      Object.values(view)
        .filter((entry) => entry.secret)
        .map((e) => e.field),
    ).toEqual(["_dsn"]);
  });

  test("Defaults are editable", async () => {
    const view = await create().settings.readSettingsView();
    expect(view.level).toMatchObject({ value: "info", source: "default", editable: true });
    expect(view.release).toMatchObject({ value: null, source: "default", editable: true });
  });

  test("A value set through env is read-only", async () => {
    const { settings } = create('[log]\nlevel = "warn"\n', {
      env: { LIVESPEC_LOG_LEVEL: "debug" },
    });
    expect((await settings.readSettingsView()).level).toMatchObject({
      value: "debug",
      source: "env",
      editable: false,
    });
  });

  test("A value set through argv is read-only", async () => {
    const { settings } = create("[server]\nport = 5001\n", { argv: ["--port", "5003"] });
    expect((await settings.readSettingsView()).port).toMatchObject({
      value: 5003,
      source: "argv",
      editable: false,
    });
  });

  test("--no-open is read-only", async () => {
    const { settings } = create("", { argv: ["--no-open"] });
    expect((await settings.readSettingsView()).open).toMatchObject({
      value: false,
      source: "argv",
      editable: false,
    });
  });

  test("A file value is editable", async () => {
    const { settings } = create("[telemetry]\ntraces_sample_rate = 0.5\n");
    expect((await settings.readSettingsView()).tracesSampleRate).toMatchObject({
      value: 0.5,
      source: "file",
      editable: true,
    });
  });

  test("Relative path is reported as written", async () => {
    const { settings } = create('[storage]\ndatabase_path = "db/main.db"\n');
    expect((await settings.readSettingsView()).databasePath).toMatchObject({
      value: "db/main.db",
      source: "file",
    });
  });

  test("The view follows a save", async () => {
    const { settings } = create();
    await settings.readSettingsView();
    const written = await settings.writeSettings({ level: "error" });
    expect(written.ok).toBe(true);
    expect((await settings.readSettingsView()).level).toMatchObject({
      value: "error",
      source: "file",
    });
  });

  test("Arguments and environment are fixed at creation", async () => {
    const env: Record<string, string | undefined> = {
      LIVESPEC_DATA_DIR: "/d",
      LIVESPEC_LOG_LEVEL: "debug",
    };
    const settings = createConfigSettings({
      input: { argv: [], env, platform: "linux", home: "/h" },
      store: createMemoryConfigFileStore(""),
    });
    env.LIVESPEC_LOG_LEVEL = "warn";
    expect((await settings.readSettingsView()).level).toMatchObject({
      value: "debug",
      source: "env",
    });
  });

  test("A malformed file fails the read", async () => {
    const broken = create("[log\n");
    await expect(broken.settings.readSettingsView()).rejects.toMatchObject({
      name: "ConfigError",
    });
    const invalid = create('[log]\nlevel = "verbose"\n');
    const error = await invalid.settings.readSettingsView().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ConfigError);
    expect(error instanceof ConfigError && error.message.startsWith("config.toml:")).toBe(true);
  });

  test("The DSN never appears in the view", async () => {
    const fileCase = create('[telemetry]\ndsn = "https://key@errors.example/1"\n');
    const fileView = await fileCase.settings.readSettingsView();
    expect(fileView._dsn).toMatchObject({ source: "file", set: true });
    expect(JSON.stringify(fileView)).not.toContain("key@errors.example");

    const envCase = create("", { env: { LIVESPEC_TELEMETRY_DSN: "https://key@errors.example/2" } });
    const envView = await envCase.settings.readSettingsView();
    expect(envView._dsn).toMatchObject({ source: "env", set: true });
    expect(JSON.stringify(envView)).not.toContain("key@errors.example");
  });

  test("An unset DSN", async () => {
    const view = await create().settings.readSettingsView();
    expect(view._dsn).toMatchObject({ source: "default", editable: true, set: false });
  });

  test("A valid write returns the new view", async () => {
    const { settings, store } = create('[log]\nlevel = "warn"\n');
    const result = await settings.writeSettings({ tracesSampleRate: 0.25, level: null });
    expect(result.ok).toBe(true);
    expect(store.text()).toContain("traces_sample_rate = 0.25");
    expect(store.text()).not.toContain("level");
    if (!result.ok) return;
    expect(result.value.tracesSampleRate).toMatchObject({ value: 0.25, source: "file" });
    expect(result.value.level).toMatchObject({ value: "info", source: "default" });
  });

  test("A read-only setting is refused", async () => {
    const { settings, store } = create("", { env: { LIVESPEC_LOG_LEVEL: "debug" } });
    const before = store.text();
    for (const level of ["warn", null]) {
      const issues = await refusedIssues(settings.writeSettings({ level }));
      expect(issues).toEqual([
        { field: "level", message: "is set by env and cannot be changed here" },
      ]);
    }
    expect(store.text()).toBe(before);
  });

  test("An unchanged read-only setting is accepted", async () => {
    const { settings, store } = create("", { env: { LIVESPEC_LOG_LEVEL: "debug" } });
    const result = await settings.writeSettings({ level: "debug", tracesSampleRate: 0.5 });
    expect(result.ok).toBe(true);
    expect(store.text()).toContain("traces_sample_rate = 0.5");
    expect(store.text()).not.toContain("level");
  });

  test("An unchanged default is not written", async () => {
    const { settings, store } = create();
    const result = await settings.writeSettings({ level: "info" });
    expect(result.ok).toBe(true);
    expect(store.text()).not.toContain("level");
    if (result.ok) expect(result.value.level.source).toBe("default");
  });

  test("A leftover notifications table survives a write", async () => {
    const { settings, store } = create("[notifications]\ndesktop = false\n");
    const result = await settings.writeSettings({ level: "warn" });
    expect(result.ok).toBe(true);
    expect(store.text()).toContain("[notifications]\ndesktop = false");
    expect(store.text()).toContain('level = "warn"');
  });

  test("An empty secret keeps the stored one", async () => {
    const { settings, store } = create(`[telemetry]\ndsn = "${DSN}"\n`);
    const result = await settings.writeSettings({ _dsn: "", level: "warn" });
    expect(result.ok).toBe(true);
    expect(store.text()).toContain(DSN);
    expect(store.text()).toContain('level = "warn"');
  });

  test("An empty secret is untouched in every state", async () => {
    const nothing = create();
    expect((await nothing.settings.writeSettings({ _dsn: "" })).ok).toBe(true);
    expect(nothing.store.text()).not.toContain("dsn");

    const fromEnv = create("", { env: { LIVESPEC_TELEMETRY_DSN: DSN } });
    expect((await fromEnv.settings.writeSettings({ _dsn: "" })).ok).toBe(true);
    expect(fromEnv.store.text()).not.toContain("dsn");
  });

  test("A secret from env cannot be probed", async () => {
    const { settings, store } = create("", { env: { LIVESPEC_TELEMETRY_DSN: DSN } });
    const issues = await refusedIssues(settings.writeSettings({ _dsn: DSN }));
    expect(issues).toEqual([
      { field: "_dsn", message: "is set by env and cannot be changed here" },
    ]);
    expect(store.text()).toBe("");
  });

  test("A null secret from env is refused", async () => {
    const { settings } = create("", { env: { LIVESPEC_TELEMETRY_DSN: DSN } });
    const issues = await refusedIssues(settings.writeSettings({ _dsn: null }));
    expect(issues.map((issue) => issue.field)).toEqual(["_dsn"]);
  });

  test("A null secret clears it", async () => {
    const { settings, store } = create(`[telemetry]\ndsn = "${DSN}"\n`);
    const result = await settings.writeSettings({ _dsn: null });
    expect(result.ok).toBe(true);
    expect(store.text()).not.toContain("dsn");
    if (result.ok) expect(result.value._dsn).toMatchObject({ set: false });
  });

  test("A new secret is stored but not returned", async () => {
    const { settings, store } = create();
    const next = "https://b@e.example/2";
    const result = await settings.writeSettings({ _dsn: next });
    expect(result.ok).toBe(true);
    expect(store.text()).toContain(next);
    if (!result.ok) return;
    expect(result.value._dsn).toMatchObject({ set: true });
    expect(JSON.stringify(result.value)).not.toContain("b@e.example");
  });

  test("An invalid value maps to its field", async () => {
    const { settings, store } = create();
    const before = store.text();
    const issues = await refusedIssues(settings.writeSettings({ tracesSampleRate: 2 }));
    expect(issues).toEqual([{ field: "tracesSampleRate", message: "must be between 0 and 1" }]);
    expect(store.text()).toBe(before);
  });

  test("An empty non-secret value maps to its field", async () => {
    const { settings, store } = create();
    const before = store.text();
    const issues = await refusedIssues(settings.writeSettings({ environment: "" }));
    expect(issues.map((issue) => issue.field)).toEqual(["environment"]);
    expect(store.text()).toBe(before);
  });

  test("An invalid stored value maps to its field", async () => {
    const invalid = '[log]\nlevel = "verbose"\n';
    const first = create(invalid);
    const issues = await refusedIssues(first.settings.writeSettings({ tracesSampleRate: 0.5 }));
    expect(issues).toEqual([
      { field: "level", message: "must be one of debug, info, warn, error" },
    ]);
    expect(first.store.text()).toBe(invalid);

    const second = create(invalid);
    const again = await refusedIssues(second.settings.writeSettings({ level: "warn" }));
    expect(again.map((issue) => issue.field)).toEqual(["level"]);
    expect(second.store.text()).toBe(invalid);
  });

  test("A wrongly typed value maps to its field", async () => {
    const { settings, store } = create();
    const before = store.text();
    const issues = await refusedIssues(settings.writeSettings({ port: "80" }));
    expect(issues.map((issue) => issue.field)).toEqual(["port"]);
    expect(store.text()).toBe(before);
  });

  test("A section that is not a table is a form-level issue", async () => {
    const { settings, store } = create("log = 3\n");
    const issues = await refusedIssues(settings.writeSettings({ tracesSampleRate: 0.5 }));
    expect(issues).toHaveLength(1);
    expect(issues[0]?.field).toBeUndefined();
    expect(issues[0]?.message.startsWith("config.toml:")).toBe(true);
    expect(store.text()).toBe("log = 3\n");
  });

  test("A malformed file is a form-level issue", async () => {
    const { settings, store } = create("[log\n");
    const before = store.text();
    const issues = await refusedIssues(settings.writeSettings({ level: "warn" }));
    expect(issues).toHaveLength(1);
    expect(issues[0]?.field).toBeUndefined();
    expect(issues[0]?.message.startsWith("config.toml:")).toBe(true);
    expect(store.text()).toBe(before);
  });

  test("An unknown field is a form-level issue", async () => {
    const { settings, store } = create();
    const before = store.text();
    const issues = await refusedIssues(settings.writeSettings({ browser: "x" }));
    expect(issues).toEqual([{ message: "unknown setting" }]);
    expect(store.text()).toBe(before);
  });

  test("Issue messages carry no values", async () => {
    const { settings, store } = create();
    const before = store.text();
    const issues = await refusedIssues(
      settings.writeSettings({ _dsn: "ftp://secret@e.example/1" }),
    );
    expect(issues.map((issue) => issue.field)).toEqual(["_dsn"]);
    const text = JSON.stringify(issues);
    expect(text).not.toContain("ftp://secret@e.example/1");
    expect(text).not.toContain("secret@e.example");
    expect(store.text()).toBe(before);
  });

  test("createConfigSettings throws ConfigError for an invalid env value", () => {
    expect(() => create("", { env: { LIVESPEC_LOG_LEVEL: "verbose" } })).toThrow(ConfigError);
  });

  test("a store write failure other than validation rethrows", async () => {
    const memory = createMemoryConfigFileStore();
    const settings = createConfigSettings({
      input: { argv: [], env: { LIVESPEC_DATA_DIR: "/d" }, platform: "linux", home: "/h" },
      store: {
        read: () => memory.read(),
        async write() {
          throw new Error("disk");
        },
      },
    });
    await expect(settings.writeSettings({ level: "warn" })).rejects.toThrow("disk");
  });
});
