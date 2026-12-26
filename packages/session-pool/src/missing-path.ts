import { realpath } from "node:fs/promises";
import { errorCode } from "./error-name.ts";

/** The codes that mean a path is not there. */
const MISSING_CODES: readonly unknown[] = ["ENOENT", "ENOTDIR"];

/** Whether `error` says that a path is not there. */
export const isMissing = (error: unknown): boolean => MISSING_CODES.includes(errorCode(error));

/** For `catch`: answers `undefined` when the path is not there and rethrows every other error. */
export const unlessMissing = (error: unknown): undefined => {
  if (isMissing(error)) return undefined;
  throw error;
};

/** The real location of `path`, `undefined` when it is not there. Rejects when it cannot be checked. */
export const realPathIfAny = (path: string): Promise<string | undefined> =>
  realpath(path).catch(unlessMissing);
