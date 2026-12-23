/** Shorter values (`true`, `1`) would make the text unreadable and protect nothing. */
const MIN_SECRET_LENGTH = 8;

/** Replaces every secret by `[redacted]`, longest first so a secret holding another one goes whole. */
export function redactSecrets(text: string, secrets: readonly string[]): string {
  return secrets
    .filter((secret) => secret.length >= MIN_SECRET_LENGTH)
    .toSorted((a, b) => b.length - a.length)
    .reduce((out, secret) => out.replaceAll(secret, () => "[redacted]"), text);
}
