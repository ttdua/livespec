const WEB_PROTOCOLS = new Set(["http:", "https:"]);

/**
 * Whether the base URL `typed` has another origin (scheme, host or port) than `stored`, which must
 * be a URL. A `typed` value that is not an `http` or `https` URL is no change: the save refuses it
 * on its field.
 */
export function originChanged(stored: string, typed: string): boolean {
  if (!URL.canParse(typed)) return false;
  const next = new URL(typed);
  return WEB_PROTOCOLS.has(next.protocol) && next.origin !== new URL(stored).origin;
}
