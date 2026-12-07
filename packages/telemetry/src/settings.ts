import type { AppConfig } from "@livespec/config";

export type TelemetrySettings = Readonly<{
  dsn: string;
  environment: string;
  release: string | undefined;
  tracesSampleRate: number;
  logs: boolean;
}>;

/** `undefined` when no DSN is configured: telemetry stays off. */
export function telemetrySettings(config: AppConfig): TelemetrySettings | undefined {
  const { dsn, environment, release, tracesSampleRate, logs } = config.telemetry;
  if (dsn === undefined) return undefined;
  return { dsn, environment, release, tracesSampleRate, logs };
}

/** Environment passed to the pi-acp child (`PI_ACP_SENTRY_*`); `{}` when telemetry is off. */
export function piAcpEnv(settings: TelemetrySettings | undefined): Record<string, string> {
  if (settings === undefined) return {};
  return {
    PI_ACP_SENTRY_DSN: settings.dsn,
    PI_ACP_SENTRY_ENVIRONMENT: settings.environment,
    ...(settings.release === undefined ? {} : { PI_ACP_SENTRY_RELEASE: settings.release }),
    PI_ACP_SENTRY_TRACES_SAMPLE_RATE: String(settings.tracesSampleRate),
    PI_ACP_SENTRY_LOGS: String(settings.logs),
  };
}
