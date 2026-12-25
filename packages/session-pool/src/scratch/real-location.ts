import { realPathIfAny } from "../missing-path.ts";

export type Location = {
  /** The real location now; absent when the path is not there. */
  readonly real: string | undefined;
  /** It was there before and now resolves elsewhere, or not at all. */
  readonly moved: boolean;
};

export type Locate = (path: string) => Promise<Location>;

/** Resolves paths and compares each with where it led the first time it was there. */
export function createLocator(): Locate {
  const first = new Map<string, string>();
  return async (path) => {
    const real = await realPathIfAny(path);
    const known = first.get(path);
    if (known !== undefined) return { real, moved: real !== known };
    if (real !== undefined) first.set(path, real);
    return { real, moved: false };
  };
}
