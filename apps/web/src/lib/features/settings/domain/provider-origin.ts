/**
 * Whether the base URL `typed` has another origin (scheme, host or port) than `stored`, which must
 * be a URL. A `typed` value that is not a URL is no change: the save refuses it on its field.
 */
export function originChanged(stored: string, typed: string): boolean {
  return URL.canParse(typed) && new URL(typed).origin !== new URL(stored).origin;
}
