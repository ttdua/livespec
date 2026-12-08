import { domainError, err, ok, type DomainError, type Result } from "@livespec/contracts";

function isTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-CA", { timeZone });
    return true;
  } catch {
    return false;
  }
}

/** A window must be non-empty; a time zone, when given, must be a valid IANA zone. */
export function validateWindow(
  from: Date,
  to: Date,
  timeZone?: string,
): Result<void, DomainError<"invalid-query">> {
  if (!(from.getTime() < to.getTime())) {
    return err(domainError("invalid-query", "from must be before to"));
  }
  if (timeZone !== undefined && !isTimeZone(timeZone)) {
    return err(domainError("invalid-query", `unknown time zone ${timeZone}`));
  }
  return ok(undefined);
}
