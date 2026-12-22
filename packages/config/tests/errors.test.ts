import { expect, test } from "bun:test";
import { ConfigError } from "../src/errors.ts";

test("joins issues one per line with exit code 2", () => {
  const error = new ConfigError([
    {
      source: "config.toml",
      path: "telemetry.traces_sample_rate",
      message: "must be between 0 and 1",
    },
    { source: "--port", path: "server.port", message: "must be an integer from 1 to 65535" },
  ]);
  expect(error.exitCode).toBe(2);
  expect(error.message).toBe(
    "config.toml: telemetry.traces_sample_rate must be between 0 and 1\n--port: server.port must be an integer from 1 to 65535",
  );
});

test("an empty path renders source and message only", () => {
  const error = new ConfigError([{ source: "config.toml", path: "", message: "invalid TOML" }]);
  expect(error.message).toBe("config.toml: invalid TOML");
});
