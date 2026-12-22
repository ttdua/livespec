import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ConfigError } from "../src/errors.ts";
import { createConfigFileStore } from "../src/file-store.ts";
import { loadAppConfig } from "../src/load.ts";

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "livespec-config-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

function load(
  opts: {
    argv?: string[];
    env?: Record<string, string>;
    platform?: NodeJS.Platform;
    home?: string;
  } = {},
) {
  return loadAppConfig({
    argv: opts.argv ?? [],
    env: { LIVESPEC_DATA_DIR: dir, ...opts.env },
    platform: opts.platform ?? "linux",
    home: opts.home ?? "/home/u",
  });
}

const writeToml = (text: string) => writeFile(join(dir, "config.toml"), text);

async function failure(run: Promise<unknown>): Promise<ConfigError> {
  try {
    await run;
  } catch (error) {
    if (error instanceof ConfigError) return error;
    throw error;
  }
  throw new Error("expected ConfigError");
}

/** Strict-mode assignment: throws when the target is frozen, where `Reflect.set` only returns false. */
function assign(target: object, key: string, value: unknown): void {
  if (!Reflect.set(target, key, value)) throw new TypeError(`cannot assign ${key}`);
}

describe("AppConfig value", () => {
  test("Defaults when nothing is configured", async () => {
    const config = await load();
    expect(config).toEqual({
      dataDir: dir,
      server: { port: undefined, open: true, browser: "xdg-open" },
      storage: { databasePath: join(dir, "livespec.db"), busyTimeoutMs: 5000 },
      telemetry: {
        dsn: undefined,
        environment: "production",
        release: undefined,
        tracesSampleRate: 1,
        logs: true,
      },
      log: { level: "info" },
      forge: {
        teaConfig: undefined,
        teaConfigPaths: ["/home/u/.config/tea/config.yml", "/home/u/.tea/tea.yml"],
      },
      notifications: { desktop: true },
    });
    expect(config.notifications.desktop).toBe(true);
  });

  test("The value is frozen", async () => {
    const config = await load();
    expect(() => assign(config.log, "level", "debug")).toThrow();
    expect(() => assign(config, "server", {})).toThrow();
    expect(config.log.level).toBe("info");
  });

  test("macOS browser default", async () => {
    const config = await load({ platform: "darwin" });
    expect(config.server.browser).toBe("open");
    expect(config.telemetry.release).toBeUndefined();
  });
});

describe("Setting names and rules", () => {
  test("Section variable name", async () => {
    const config = await load({ env: { LIVESPEC_TELEMETRY_TRACES_SAMPLE_RATE: "0.25" } });
    expect(config.telemetry.tracesSampleRate).toBe(0.25);
  });

  test("Leading-dot decimal", async () => {
    const config = await load({ env: { LIVESPEC_TELEMETRY_TRACES_SAMPLE_RATE: ".5" } });
    expect(config.telemetry.tracesSampleRate).toBe(0.5);
  });

  test("Boolean forms", async () => {
    expect((await load({ env: { LIVESPEC_TELEMETRY_LOGS: "1" } })).telemetry.logs).toBe(true);
    await writeToml('[telemetry]\nlogs = "yes"\n');
    expect((await failure(load())).message).toContain("config.toml: telemetry.logs");
  });

  test("Busy timeout below the minimum", async () => {
    await writeToml("[storage]\nbusy_timeout_ms = 4999\n");
    expect((await failure(load())).message).toContain("config.toml: storage.busy_timeout_ms");
  });

  test("DSN that is not an http URL", async () => {
    const error = await failure(
      load({ env: { LIVESPEC_TELEMETRY_DSN: "ftp://errors.example/1" } }),
    );
    expect(error.message).toContain("LIVESPEC_TELEMETRY_DSN: telemetry.dsn");
    expect(error.message).not.toContain("ftp://errors.example/1");
  });

  test("Relative database path", async () => {
    await writeToml('[storage]\ndatabase_path = "db/main.db"\n');
    expect((await load()).storage.databasePath).toBe(join(dir, "db/main.db"));
    await writeToml('[storage]\ndatabase_path = "/abs/main.db"\n');
    expect((await load()).storage.databasePath).toBe("/abs/main.db");
  });

  test("Open flag and browser from the environment", async () => {
    const config = await load({
      env: { LIVESPEC_OPEN: "0", LIVESPEC_BROWSER: "/usr/bin/firefox" },
    });
    expect(config.server.open).toBe(false);
    expect(config.server.browser).toBe("/usr/bin/firefox");
  });

  test("Desktop notifications from each source", async () => {
    expect(
      (await load({ env: { LIVESPEC_NOTIFICATIONS_DESKTOP: "0" } })).notifications.desktop,
    ).toBe(false);
    await writeToml("[notifications]\ndesktop = false\n");
    expect((await load()).notifications.desktop).toBe(false);
    await writeToml('[notifications]\ndesktop = "off"\n');
    expect((await failure(load())).message).toContain("config.toml: notifications.desktop");
  });

  test("--no-open", async () => {
    await writeToml("[server]\nopen = true\n");
    expect((await load({ argv: ["--no-open"] })).server.open).toBe(false);
  });
});

describe("Source precedence", () => {
  test("Empty variable and missing file", async () => {
    expect((await load({ env: { LIVESPEC_LOG_LEVEL: "" } })).log.level).toBe("info");
  });

  test("Argv wins over env and file", async () => {
    await writeToml("[server]\nport = 5001\n");
    const config = await load({ env: { LIVESPEC_PORT: "5002" }, argv: ["--port", "5003"] });
    expect(config.server.port).toBe(5003);
  });

  test("Env wins over the file", async () => {
    await writeToml('[log]\nlevel = "warn"\n');
    expect((await load({ env: { LIVESPEC_LOG_LEVEL: "debug" } })).log.level).toBe("debug");
  });

  test("The file wins over the default", async () => {
    await writeToml('[telemetry]\ndsn = "https://key@errors.example/1"\n');
    expect((await load()).telemetry.dsn).toBe("https://key@errors.example/1");
  });

  test("The file is read from the data directory", async () => {
    await writeToml('[log]\nlevel = "error"\n');
    expect((await load()).log.level).toBe("error");
  });
});

describe("Validation names the source and field", () => {
  test("Out-of-range value in the file", async () => {
    await writeToml("[telemetry]\ntraces_sample_rate = 2\n");
    expect((await failure(load())).message).toContain("config.toml: telemetry.traces_sample_rate");
  });

  test("Invalid environment variable", async () => {
    const error = await failure(load({ env: { LIVESPEC_LOG_LEVEL: "verbose" } }));
    expect(error.message).toContain("LIVESPEC_LOG_LEVEL: log.level");
  });

  test("Several invalid values are all reported", async () => {
    await writeToml("[log]\nlevel = 3\n");
    const error = await failure(load({ argv: ["--port", "70000"] }));
    expect(error.message).toContain("--port: server.port");
    expect(error.message).toContain("config.toml: log.level");
  });

  test("Malformed file", async () => {
    await writeToml("a = ");
    expect((await failure(load())).message.startsWith("config.toml:")).toBe(true);
  });

  test("Unknown keys are ignored", async () => {
    await writeToml('[future]\nx = 1\n[log]\ncolour = "auto"\n');
    expect((await load()).log.level).toBe("info");
  });

  test("a relative data dir is a ConfigError", async () => {
    const run = loadAppConfig({
      argv: [],
      env: { LIVESPEC_DATA_DIR: "rel" },
      platform: "linux",
      home: "/h",
    });
    expect((await failure(run)).message).toBe("LIVESPEC_DATA_DIR: must be an absolute path");
  });
});

describe("forge section", () => {
  test("Default tea lookup paths", async () => {
    const linux = await load({ home: "/h" });
    expect(linux.forge.teaConfigPaths).toEqual(["/h/.config/tea/config.yml", "/h/.tea/tea.yml"]);
    const xdg = await load({ home: "/h", env: { XDG_CONFIG_HOME: "/x" } });
    expect(xdg.forge.teaConfigPaths).toEqual(["/x/tea/config.yml", "/h/.tea/tea.yml"]);
    const mac = await load({ home: "/h", platform: "darwin" });
    expect(mac.forge.teaConfigPaths).toEqual([
      "/h/Library/Application Support/tea/config.yml",
      "/h/.tea/tea.yml",
    ]);
  });

  test("Configured tea config path from the environment", async () => {
    const config = await load({ env: { LIVESPEC_FORGE_TEA_CONFIG: "/etc/tea.yml" } });
    expect(config.forge.teaConfig).toBe("/etc/tea.yml");
    expect(config.forge.teaConfigPaths).toEqual(["/etc/tea.yml"]);
  });

  test("Configured tea config path from config.toml", async () => {
    await writeToml('[forge]\ntea_config = "/etc/tea.yml"\n');
    const config = await load();
    expect(config.forge.teaConfig).toBe("/etc/tea.yml");
    expect(config.forge.teaConfigPaths).toEqual(["/etc/tea.yml"]);
  });

  test("Relative tea config path", async () => {
    await writeToml('[forge]\ntea_config = "tea.yml"\n');
    expect((await load()).forge.teaConfigPaths).toEqual([join(dir, "tea.yml")]);
  });

  test("Empty LIVESPEC_FORGE_TEA_CONFIG counts as unset", async () => {
    const config = await load({ env: { LIVESPEC_FORGE_TEA_CONFIG: "" } });
    expect(config.forge.teaConfig).toBeUndefined();
    expect(config.forge.teaConfigPaths).toEqual([
      "/home/u/.config/tea/config.yml",
      "/home/u/.tea/tea.yml",
    ]);
  });

  test("teaConfigPaths is frozen", async () => {
    const config = await load({ env: { LIVESPEC_FORGE_TEA_CONFIG: "/etc/tea.yml" } });
    expect(config.forge.teaConfigPaths).toEqual(["/etc/tea.yml"]);
    expect(() => {
      Reflect.apply(Array.prototype.push, config.forge.teaConfigPaths, ["/other"]);
    }).toThrow();
  });
});

describe("Removing a key", () => {
  test("Removing a key → default", async () => {
    const store = createConfigFileStore(join(dir, "config.toml"));
    await store.write({ log: { level: "warn" } });
    expect((await load()).log.level).toBe("warn");
    await store.write({ log: { level: null } });
    expect((await load()).log.level).toBe("info");
  });
});
