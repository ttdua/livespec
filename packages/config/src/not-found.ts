import { isRecord } from "@livespec/contracts";

/** True for the error Node raises when a path does not exist. */
export function isNotFound(error: unknown): boolean {
  return isRecord(error) && error["code"] === "ENOENT";
}
