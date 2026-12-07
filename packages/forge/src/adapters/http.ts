import type { ForgeErrorCode } from "../ports.ts";

/**
 * Maps an HTTP answer to a failure code; `undefined` means the answer needs no failure.
 * GitHub accepts only 200. Gitea leaves every non-401 answer below 500 to the caller.
 */
export function statusError(
  status: number,
  headers: Headers,
  kind: "github" | "gitea",
): ForgeErrorCode | undefined {
  if (status === 401) return "unauthorized";
  if (status >= 500) return "unavailable";
  if (kind === "gitea") return undefined;
  if (status === 200) return undefined;
  if (status === 429) return "rate-limited";
  if (status === 403 && headers.get("x-ratelimit-remaining") === "0") return "rate-limited";
  return "invalid";
}
