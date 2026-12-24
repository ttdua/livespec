/** The prefix of the variables `nono` reads its own options from. */
const NONO_PREFIX = "NONO_";

/** `env` without the variables that configure `nono`. */
export function withoutNonoSettings(
  env: Readonly<Record<string, string | undefined>>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(env)) {
    if (value !== undefined && !key.startsWith(NONO_PREFIX)) out[key] = value;
  }
  return out;
}
