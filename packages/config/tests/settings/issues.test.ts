import { describe, expect, test } from "bun:test";
import { toSettingsIssues } from "../../src/settings/issues.ts";

describe("toSettingsIssues", () => {
  test("a known field path keeps its field", () => {
    expect(
      toSettingsIssues([
        {
          source: "config.toml",
          path: "telemetry.traces_sample_rate",
          message: "must be between 0 and 1",
        },
      ]),
    ).toEqual([{ field: "tracesSampleRate", message: "must be between 0 and 1" }]);
  });

  test("a syntax error is form-level with the config.toml prefix", () => {
    expect(
      toSettingsIssues([
        { source: "config.toml", path: "", message: "line 1, column 1: invalid TOML" },
      ]),
    ).toEqual([{ message: "config.toml: line 1, column 1: invalid TOML" }]);
  });

  test("a section that is not a table is form-level", () => {
    expect(
      toSettingsIssues([{ source: "config.toml", path: "log", message: "must be a table" }]),
    ).toEqual([{ message: "config.toml: log must be a table" }]);
  });

  test("an unknown key path is form-level", () => {
    expect(
      toSettingsIssues([
        { source: "config.toml", path: "log.colour", message: "is not a known setting" },
      ]),
    ).toEqual([{ message: "config.toml: log.colour is not a known setting" }]);
  });

  test("a path of a field without a name is form-level", () => {
    expect(
      toSettingsIssues([
        { source: "config.toml", path: "server.browser", message: "must be a non-empty string" },
      ]),
    ).toEqual([{ message: "config.toml: server.browser must be a non-empty string" }]);
  });
});
