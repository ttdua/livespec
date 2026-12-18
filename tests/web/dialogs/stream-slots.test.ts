import { describe, expect, test } from "bun:test";
import { createStreamSlots } from "../../../apps/web/src/lib/features/dialogs/server/stream-slots.ts";

describe("stream slots", () => {
  test("a newer claim of a slot aborts the stream it supersedes", () => {
    const slots = createStreamSlots();
    const first = slots.claim("t/0", 1, new AbortController().signal);
    expect(first.aborted).toBe(false);
    const second = slots.claim("t/0", 2, new AbortController().signal);
    expect(first.aborted).toBe(true);
    expect(second.aborted).toBe(false);
  });

  test("a reconnect of the same generation takes over from the old connection", () => {
    const slots = createStreamSlots();
    const first = slots.claim("t/0", 3, new AbortController().signal);
    const again = slots.claim("t/0", 3, new AbortController().signal);
    expect(first.aborted).toBe(true);
    expect(again.aborted).toBe(false);
  });

  test("a claim older than the slot's is refused at once", () => {
    const slots = createStreamSlots();
    const current = slots.claim("t/0", 5, new AbortController().signal);
    const stale = slots.claim("t/0", 4, new AbortController().signal);
    expect(stale.aborted).toBe(true);
    expect(current.aborted).toBe(false);
  });

  test("slots are independent, and the client's own abort ends the claim", () => {
    const slots = createStreamSlots();
    const client = new AbortController();
    const a = slots.claim("t/0", 1, client.signal);
    const b = slots.claim("t/1", 1, new AbortController().signal);
    client.abort();
    expect(a.aborted).toBe(true);
    expect(b.aborted).toBe(false);
  });

  test("a finished slot is forgotten", () => {
    const slots = createStreamSlots();
    const client = new AbortController();
    slots.claim("t/0", 9, client.signal);
    client.abort();
    expect(slots.size()).toBe(0);
  });

  test("an empty release claim of a newer generation ends the stream and holds the slot against stale ones", () => {
    const slots = createStreamSlots();
    const live = slots.claim("t/0", 3, new AbortController().signal);
    const gone = new AbortController();
    slots.claim("t/0", 4, gone.signal);
    expect(live.aborted).toBe(true);
    expect(slots.claim("t/0", 2, new AbortController().signal).aborted).toBe(true);
    gone.abort();
    expect(slots.size()).toBe(0);
  });
});
