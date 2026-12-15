import type { LogLevel } from "@livespec/contracts";

export type { LogLevel };

export type AppConfig = Readonly<{
  dataDir: string;
  server: Readonly<{ port: number | undefined; open: boolean; browser: string }>;
  storage: Readonly<{ databasePath: string; busyTimeoutMs: number }>;
  telemetry: Readonly<{
    dsn: string | undefined;
    environment: string;
    release: string | undefined;
    tracesSampleRate: number;
    logs: boolean;
  }>;
  log: Readonly<{ level: LogLevel }>;
  forge: Readonly<{ teaConfig: string | undefined; teaConfigPaths: readonly string[] }>;
  notifications: Readonly<{ desktop: boolean }>;
}>;

export type Scalar = string | number | boolean;

export const isScalar = (value: unknown): value is Scalar =>
  typeof value === "string" || typeof value === "number" || typeof value === "boolean";
export type Section = "server" | "storage" | "telemetry" | "log" | "forge" | "notifications";
/** Every known section, in file order. */
export const SECTIONS: readonly Section[] = [
  "server",
  "storage",
  "telemetry",
  "log",
  "forge",
  "notifications",
];

/** Known keys only, file key names (snake_case). */
export type ConfigFileValues = { [S in Section]?: Record<string, Scalar> };

/** `null` removes the key. */
export type ConfigPatch = { [S in Section]?: Record<string, Scalar | null> };

/** Values keyed by AppConfig props (camelCase), the result of the argv, env and file readers. */
export type PartialSettings = { [S in Section]?: Record<string, Scalar> };

export type ProcessInput = {
  argv: readonly string[];
  env: Readonly<Record<string, string | undefined>>;
  platform: NodeJS.Platform;
  home: string;
};
