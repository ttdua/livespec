import type { SessionId } from "@livespec/contracts";
import type { Attempt } from "../domain/attempt.ts";
import { unitTaskId, type Build } from "../domain/build.ts";
import { chooseSession, type SessionChoice } from "../domain/choose-session.ts";
import type { LoopSession } from "../domain/facts.ts";
import { isOpen, latestSession } from "./build-facts.ts";
import type { FixLoopServiceDeps } from "./deps.ts";

export type RoundSession = { readonly sessionId: SessionId; readonly taskId: string };

type Question = {
  readonly build: Build;
  readonly round: number;
  readonly attempts: readonly Attempt[];
  /** Whether the latest session may be reused; false asks for a new one. */
  readonly reuse: boolean;
};

/** The attempts up to the newest one that got a session, and that task's latest session. */
async function opened(
  deps: FixLoopServiceDeps,
  q: Question,
): Promise<{ attempts: readonly Attempt[]; latest: LoopSession | undefined }> {
  for (let end = q.attempts.length; end > 0; end--) {
    const attempt = q.attempts[end - 1];
    const latest = attempt && (await latestSession(deps, q.build, attempt.taskId));
    if (latest !== undefined) return { attempts: q.attempts.slice(0, end), latest };
  }
  return { attempts: [], latest: undefined };
}

async function ask(
  deps: FixLoopServiceDeps,
  q: Question,
): Promise<{ choice: SessionChoice; latest: LoopSession | undefined }> {
  const { attempts, latest } = await opened(deps, q);
  const choice = chooseSession({
    round: q.round,
    budgetFrom: q.build.budgetFrom,
    attempts,
    ...(latest ? { latest } : {}),
    usable: q.reuse && latest !== undefined && isOpen(latest),
  });
  return { choice, latest };
}

/** How the new session that follows `attempts` is opened. */
export async function newSession(
  deps: FixLoopServiceDeps,
  q: Omit<Question, "reuse">,
): Promise<Extract<SessionChoice, { kind: "open" }>> {
  const { choice } = await ask(deps, { ...q, reuse: false });
  if (choice.kind !== "open") throw new Error("a session was reused where a new one was asked");
  return choice;
}

/** The session and task of a round: the latest one when it can be used, else a reserved id. */
export async function roundSession(
  deps: FixLoopServiceDeps,
  q: Omit<Question, "reuse"> & { readonly reuse: boolean },
): Promise<RoundSession> {
  const { choice, latest } = await ask(deps, q);
  if (choice.kind === "reuse" && latest !== undefined) {
    return { sessionId: latest.id, taskId: choice.attempt.taskId };
  }
  const sessionId = deps.ids.next("session");
  return { sessionId, taskId: unitTaskId(q.build.unitId, sessionId) };
}
