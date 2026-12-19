import type { ChangeId, ProjectId } from "@livespec/contracts";
import type { ChatMessage } from "../domain/message.ts";
import { routingAttempt } from "../domain/attempt.ts";
import type { OrchestratorTestbed } from "./testbed.ts";

const must = <T>(r: { ok: true; value: T } | { ok: false; error: { code: string } }): T => {
  if (!r.ok) throw new Error(`unexpected ${r.error.code}`);
  return r.value;
};

/** Stores a user message straight in the store (no routing, no submission). */
export async function storeUser(
  s: OrchestratorTestbed,
  p: ProjectId,
  key: string,
  thread?: { kind: "change"; id: ChangeId },
): Promise<ChatMessage> {
  const stored = await s.chat.insert({
    projectId: p,
    author: "user",
    text: `text ${key}`,
    references: [],
    widgets: [],
    key,
    at: s.clock.now(),
    ...(thread === undefined ? {} : { thread }),
  });
  return stored.message;
}

/** `n` user messages with a `reply` record and the marker, optionally submitted: routed history. */
export async function seedRouted(
  s: OrchestratorTestbed,
  p: ProjectId,
  n: number,
  opts: { submitted: boolean; thread?: ChangeId; mark?: boolean },
): Promise<ChatMessage[]> {
  const messages: ChatMessage[] = [];
  for (let i = 0; i < n; i += 1) {
    const m = await storeUser(
      s,
      p,
      `h${opts.thread === undefined ? "s" : "t"}${i}`,
      opts.thread === undefined ? undefined : { kind: "change", id: opts.thread },
    );
    const record = must(
      await s.routing.record({
        projectId: p,
        messageId: m.id,
        routing: { decision: "reply" },
        reason: "seed",
        evidence: [m.text],
      }),
    );
    if (opts.mark !== false) {
      await s.chat.markRouted(p, [{ id: m.id, attempt: routingAttempt(record) }]);
    }
    if (opts.submitted) await s.chat.markSubmitted(p, m.id, 1);
    messages.push(m);
  }
  return messages;
}
