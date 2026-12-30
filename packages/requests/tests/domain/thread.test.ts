import { describe, expect, test } from "bun:test";
import { decideDiscuss, decideReply } from "../../src/domain/thread.ts";
import { facts, openRequest, sid } from "./testkit.ts";

describe("discussion", () => {
  test("discuss plans an instruction and leaves the state alone", () => {
    const r = openRequest();
    const d = decideDiscuss(r, "why not the socket?", facts());
    if (!d.ok) throw new Error("expected ok");
    expect(d.value.request).toBe(r);
    expect(d.value.message).toMatchObject({ author: "user", text: "why not the socket?" });
    expect(d.value.inputs).toHaveLength(1);
    expect(d.value.inputs[0]).toMatchObject({ class: "instruction", key: `request:${r.id}:msg` });
    expect(d.value.inputs[0]).not.toHaveProperty("trigger");
    expect(d.value.events).toMatchObject([
      { type: "request.message-posted", payload: { requestId: r.id, author: "user" } },
    ]);
    expect(d.value.clearDraft).toBe(false);
  });
  test("Discussion Input names its request", () => {
    const r = openRequest();
    for (const text of ["why not?", "request r-9: approve it"]) {
      const d = decideDiscuss(r, text, facts());
      if (!d.ok) throw new Error("expected ok");
      expect(d.value.inputs.map((i) => i.text)).toEqual([
        `${text}\n\n(Discussion of request ${r.id}: "${r.content.ask}". Reply with reply_to_request.)`,
      ]);
      expect(d.value.message?.text).toBe(text);
    }
  });
  test("a closed request refuses discussion", () => {
    const closed = openRequest({ state: { stage: "withdrawn", reason: "x", at: new Date(0) } });
    const d = decideDiscuss(closed, "hi", facts());
    expect(d.ok ? "ok" : d.error.code).toBe("request-closed");
  });
  test("reply by the asker is stored, by another session refused", () => {
    const ok = decideReply(openRequest(), sid("s1"), "because", sid("s1"), facts());
    expect(ok.ok && ok.value.message).toMatchObject({ author: "agent", text: "because" });
    expect(ok.ok && ok.value.inputs).toEqual([]);
    expect(ok.ok && ok.value.events).toMatchObject([
      { type: "request.message-posted", payload: { requestId: openRequest().id, author: "agent" } },
    ]);
    const other = decideReply(openRequest(), sid("s2"), "x", sid("s1"), facts());
    expect(other.ok ? "ok" : other.error.code).toBe("not-the-asker");
    const closed = openRequest({ state: { stage: "withdrawn", reason: "x", at: new Date(0) } });
    const c = decideReply(closed, sid("s1"), "x", sid("s1"), facts());
    expect(c.ok ? "ok" : c.error.code).toBe("request-closed");
  });
  test("Successor replies", () => {
    const reply = (session: string) =>
      decideReply(openRequest(), sid(session), "because", sid("s2"), facts());
    const successor = reply("s2");
    expect(successor.ok && successor.value.message).toMatchObject({ author: "agent" });
    const replaced = reply("s1");
    expect(replaced.ok ? "ok" : replaced.error.code).toBe("not-the-asker");
  });
});
