import type { Result } from "@livespec/contracts";
import type { PartialSettings, ProcessInput } from "./app-config.ts";
import { resolveDataDir } from "./data-dir.ts";
import type { ConfigIssue } from "./errors.ts";
import { readArgv } from "./sources/argv.ts";
import { readEnv } from "./sources/env.ts";

/** The process-level layers: the data dir, then env and argv. Throws `ConfigError` for an invalid data dir. */
export function readProcessLayers(input: ProcessInput): {
  dataDir: string;
  env: Result<PartialSettings, ConfigIssue[]>;
  argv: Result<PartialSettings, ConfigIssue[]>;
} {
  const dataDir = resolveDataDir(input.env, input.platform, input.home);
  const argv = readArgv(input.argv);
  return {
    dataDir,
    env: readEnv(input.env),
    argv: argv.ok ? { ok: true, value: { server: { ...argv.value } } } : argv,
  };
}
