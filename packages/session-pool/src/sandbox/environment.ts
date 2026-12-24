/** nono reads options from these, which could widen a profile. */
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
