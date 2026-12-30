import type { SessionId } from "@livespec/contracts";
import type { Request } from "../domain/request.ts";
import type { RequestsServiceDeps } from "./deps.ts";

/** The outbox stores the message and shows it to the user, so it carries a code only. */
export const failure = (code: string): Error => new Error(`requests.input failed: ${code}`);

/** `run`, with anything it throws replaced by the `failure` of `code`. */
export async function coded<T>(code: string, run: () => Promise<T>): Promise<T> {
  return run().catch(() => {
    throw failure(code);
  });
}

/**
 * The session that holds the asker's role now; without an asker, the one the subject change or
 * Shaping has now.
 *
 * @throws an error carrying a code only when a lookup fails.
 */
export async function recipientOf(
  deps: RequestsServiceDeps,
  request: Request,
): Promise<SessionId | undefined> {
  const { asker, subject } = request;
  if (asker !== undefined) {
    return coded("holder-failed", async () => deps.askers.holderOf(asker));
  }
  return coded("of-failed", async () =>
    subject.kind === "change"
      ? deps.mainSessions.of(subject.changeId)
      : deps.mainSessions.ofShaping(subject.shapingId),
  );
}
