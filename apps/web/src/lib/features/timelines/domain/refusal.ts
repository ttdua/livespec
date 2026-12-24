import { isRecord } from "@livespec/contracts";

const FALLBACK_REASON = "The action could not be completed. Try again.";
const REFUSAL_STATUSES: readonly unknown[] = [404, 409];

/** Why an action failed: the server's reason of a refusal, else a general one. */
export function refusalOf(cause: unknown): string {
  if (!isRecord(cause) || !REFUSAL_STATUSES.includes(cause["status"])) return FALLBACK_REASON;
  const { body } = cause;
  const message = isRecord(body) ? body["message"] : undefined;
  return typeof message === "string" && message !== "" ? message : FALLBACK_REASON;
}
