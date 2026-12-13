const DAEMON_PREFIX = "LIVESPEC_";

/** The agent's environment: the daemon's without `LIVESPEC_*` keys, plus the telemetry variables. */
export function agentEnv(
  daemon: Readonly<Record<string, string | undefined>>,
  telemetry: Readonly<Record<string, string>>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(daemon)) {
    if (value !== undefined && !key.startsWith(DAEMON_PREFIX)) out[key] = value;
  }
  return { ...out, ...telemetry };
}
