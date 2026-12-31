import type { SessionId } from "@livespec/contracts";
import type { Request } from "../domain/request.ts";
import type { RequestsServiceDeps } from "./deps.ts";

/** `run`, with anything it throws replaced by an error that carries `code` only. */
async function lookup<T>(code: string, run: () => Promise<T>): Promise<T> {
  return run().catch(() => {
    throw new Error(`request recipient lookup failed: ${code}`);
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
    return lookup("holder-failed", async () => deps.askers.holderOf(asker));
  }
  return lookup("of-failed", async () =>
    subject.kind === "change"
      ? deps.mainSessions.of(subject.changeId)
      : deps.mainSessions.ofShaping(subject.shapingId),
  );
}
