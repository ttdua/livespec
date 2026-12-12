export const MAX_NAME_LENGTH = 41;
export const NAME_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** First free of `base`, `base-2`, `base-3`, …; the base is cut so each name fits. */
export function allocateName(base: string, taken: ReadonlySet<string>): string {
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) {
    const suffix = `-${n}`;
    const cut = base.slice(0, MAX_NAME_LENGTH - suffix.length).replace(/-+$/, "");
    const candidate = `${cut}${suffix}`;
    if (!taken.has(candidate)) return candidate;
  }
}
