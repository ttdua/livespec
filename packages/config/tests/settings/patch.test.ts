import { describe, expect, test } from "bun:test";
import { err, ok } from "@livespec/contracts";
import { defaults } from "../../src/defaults.ts";
import type { SettingLayers } from "../../src/merge.ts";
import { toConfigPatch } from "../../src/settings/patch.ts";
import type { SettingField } from "../../src/fields.ts";
import { buildSettingsView } from "../../src/settings/view.ts";

const base = defaults("linux", "/d");
const none: SettingLayers = { argv: {}, env: {}, file: {} };
const DSN = "https://a@e.example/1";

function viewWith(layers: Partial<SettingLayers> = {}) {
  return buildSettingsView({ ...none, ...layers }, base);
}

const defaultView = viewWith();
const fileLevel = viewWith({ file: { log: { level: "warn" } } });
const envLevel = viewWith({ env: { log: { level: "debug" } } });
const fileDsn = viewWith({ file: { telemetry: { dsn: DSN } } });
const envDsn = viewWith({ env: { telemetry: { dsn: DSN } } });

/** Tests pass deliberately invalid keys or values; the type admits only known scalars. */

const envRefusal = (field: SettingField) => ({
  field,
  message: "is set by env and cannot be changed here",
});

describe("toConfigPatch", () => {
  test("an empty patch is ok and empty", () => {
    expect(toConfigPatch({}, defaultView)).toEqual(ok({}));
  });

  test("changed values map to file keys and null removes", () => {
    expect(toConfigPatch({ tracesSampleRate: 0.25, level: null }, fileLevel)).toEqual(
      ok({ telemetry: { traces_sample_rate: 0.25 }, log: { level: null } }),
    );
  });

  test("a non-secret value equal to the current one is skipped", () => {
    expect(toConfigPatch({ level: "info" }, defaultView)).toEqual(ok({}));
    expect(toConfigPatch({ level: "debug" }, envLevel)).toEqual(ok({}));
  });

  test("omitted and undefined entries are skipped", () => {
    expect(toConfigPatch({ level: undefined }, defaultView)).toEqual(ok({}));
  });

  test("null at source default is skipped without an empty section", () => {
    expect(toConfigPatch({ level: null, _dsn: null, release: null }, defaultView)).toEqual(ok({}));
  });

  test("an empty secret is skipped in every state", () => {
    expect(toConfigPatch({ _dsn: "" }, defaultView)).toEqual(ok({}));
    expect(toConfigPatch({ _dsn: "" }, fileDsn)).toEqual(ok({}));
    expect(toConfigPatch({ _dsn: "" }, envDsn)).toEqual(ok({}));
  });

  test("null for a file-set DSN removes it", () => {
    expect(toConfigPatch({ _dsn: null }, fileDsn)).toEqual(ok({ telemetry: { dsn: null } }));
  });

  test("null for an env-set DSN is refused on _dsn", () => {
    expect(toConfigPatch({ _dsn: null }, envDsn)).toEqual(err([envRefusal("_dsn")]));
  });

  test("an env DSN cannot be probed by sending the same value", () => {
    expect(toConfigPatch({ _dsn: DSN }, envDsn)).toEqual(err([envRefusal("_dsn")]));
  });

  test("release null at default is skipped", () => {
    expect(toConfigPatch({ release: null }, defaultView)).toEqual(ok({}));
  });

  test("several refusals in one patch are all returned", () => {
    const result = toConfigPatch({ browser: 1, level: "warn" }, envLevel);
    expect(result).toEqual(err([{ message: "unknown setting" }, envRefusal("level")]));
  });

  test("a read-only env level is refused for a new value and for null", () => {
    expect(toConfigPatch({ level: "warn" }, envLevel)).toEqual(err([envRefusal("level")]));
    expect(toConfigPatch({ level: null }, envLevel)).toEqual(err([envRefusal("level")]));
  });

  test("unknown keys are form-level issues without a field", () => {
    for (const key of ["browser", "dsn", "constructor", "__proto__"]) {
      const patch = Object.fromEntries([[key, "x"]]);
      expect(toConfigPatch(patch, defaultView)).toEqual(err([{ message: "unknown setting" }]));
    }
  });

  test("a non-scalar value is a field issue with the field rule", () => {
    expect(toConfigPatch({ level: {} }, defaultView)).toEqual(
      err([{ field: "level", message: "must be one of debug, info, warn, error" }]),
    );
    expect(toConfigPatch({ port: [1] }, defaultView)).toEqual(
      err([{ field: "port", message: "must be an integer from 1 to 65535" }]),
    );
  });

  test("a wrongly typed scalar is not refused here", () => {
    expect(toConfigPatch({ port: "80" }, defaultView)).toEqual(ok({ server: { port: "80" } }));
  });
});
