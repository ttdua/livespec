const DEFAULT_PORT = 4399;

/**
 * Dev server port for `task e2e:playwright`. Unset or blank falls back to the
 * default. Anything else must be a whole number from 1 to 65535: a value like
 * `4500x` is rejected, not silently read as 4500.
 */
export function e2ePort(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env.LIVESPEC_E2E_PORT ?? "";
  const trimmed = raw.trim();
  if (trimmed === "") return DEFAULT_PORT;
  const port = /^\d+$/.test(trimmed) ? Number(trimmed) : Number.NaN;
  if (!(port >= 1 && port <= 65535)) {
    throw new Error(`LIVESPEC_E2E_PORT must be an integer between 1 and 65535, got "${raw}"`);
  }
  return port;
}
