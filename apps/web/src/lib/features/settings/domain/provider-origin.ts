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

/**
 * The origin the key of a stored provider would newly be sent to by saving the base URL `typed`, or
 * `null` when there is nothing to ask: no stored custom provider, no key, the same origin, or one
 * the user already `kept` the key for.
 */
export function originToConfirm(
  stored: { readonly baseUrl: string; readonly hasKey: boolean } | undefined,
  typed: string,
  kept: string | null,
): string | null {
  if (stored === undefined || !stored.hasKey || !originChanged(stored.baseUrl, typed)) return null;
  const { origin } = new URL(typed);
  return origin === kept ? null : origin;
}
