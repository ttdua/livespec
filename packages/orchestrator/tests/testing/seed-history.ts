import type { ChangeId, ProjectId } from "@livespec/contracts";
import type { ChatMessage } from "../../src/domain/message.ts";
import { routingAttempt } from "../../src/domain/attempt.ts";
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
  text = `text ${key}`,
): Promise<ChatMessage> {
  const stored = await s.chat.insert({
    projectId: p,
    author: "user",
    text,
    references: [],
    widgets: [],
    key,
    at: s.clock.now(),
    ...(thread === undefined ? {} : { thread }),
  });
  return stored.message;
}

/**
 * `n` user messages, numbered from `opts.from` and all with `opts.text` when given, with a `reply` record and the marker, optionally submitted: routed
 * history.
 */
export async function seedRouted(
  s: OrchestratorTestbed,
  p: ProjectId,
  n: number,
  opts: { submitted: boolean; thread?: ChangeId; from?: number; text?: string },
): Promise<ChatMessage[]> {
  const messages: ChatMessage[] = [];
  for (let i = 0; i < n; i += 1) {
    const m = await storeUser(
      s,
      p,
      `h${opts.thread === undefined ? "s" : "t"}${(opts.from ?? 0) + i}`,
      opts.thread === undefined ? undefined : { kind: "change", id: opts.thread },
      opts.text,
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
    await s.chat.markRouted(p, [{ id: m.id, attempt: routingAttempt(record) }]);
    if (opts.submitted) await s.chat.markSubmitted(p, m.id, 1);
    messages.push(m);
  }
  return messages;
}

const BATCH = 500;

/**
 * The history `seedRouted` leaves when submitted and without a thread, for long histories: the first
 * message goes through the stores and the rows they wrote are copied for the others in batches.
 */
export async function seedRoutedInBulk(
  s: OrchestratorTestbed,
  p: ProjectId,
  n: number,
  opts: { from: number; text: string },
): Promise<void> {
  const [first] = await seedRouted(s, p, 1, { ...opts, submitted: true });
  if (first === undefined) throw new Error("nothing seeded");
  const message = await s.db
    .selectFrom("orchestrator_chat_messages")
    .selectAll()
    .where("project_id", "=", p)
    .where("id", "=", first.id)
    .executeTakeFirstOrThrow();
  const record = await s.db
    .selectFrom("routing_records")
    .selectAll()
    .where("project_id", "=", p)
    .where("message_id", "=", first.id)
    .executeTakeFirstOrThrow();
  const copies = Array.from({ length: n - 1 }, (_, i) => ({
    seq: message.seq + i + 1,
    id: `msg-${message.seq + i + 1}`,
    key: `hs${opts.from + i + 1}`,
  }));
  for (let start = 0; start < copies.length; start += BATCH) {
    const batch = copies.slice(start, start + BATCH);
    await s.db.transaction().execute(async (trx) => {
      await trx
        .insertInto("orchestrator_chat_messages")
        .values(batch.map(({ seq, id, key }) => ({ ...message, seq, id, idempotency_key: key })))
        .execute();
      await trx
        .insertInto("routing_records")
        .values(batch.map(({ id }) => ({ ...record, message_id: id })))
        .execute();
    });
  }
}
