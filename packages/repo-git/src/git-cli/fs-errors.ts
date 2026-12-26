import { isRecord } from "@livespec/contracts";

/** The `code` of a Node filesystem error, e.g. `ENOENT`; undefined for anything else. */
export function errnoCode(error: unknown): string | undefined {
  return isRecord(error) && typeof error["code"] === "string" ? error["code"] : undefined;
}

/** True when the error says that the path does not exist. */
export function isMissing(error: unknown): boolean {
  const code = errnoCode(error);
  return code === "ENOENT" || code === "ENOTDIR";
}
