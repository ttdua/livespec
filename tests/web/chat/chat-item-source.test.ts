import { describe, expect, test } from "bun:test";
import { domainError, err, ok } from "@livespec/contracts";
import { createChatItemSource } from "../../../apps/web/src/lib/features/chat/server/chat-item-source.ts";

const known = "p1";
const source = createChatItemSource({
  get: async (id) => (id === known ? ok({} as never) : err(domainError("project-not-found", "no"))),
});

describe("chat item source", () => {
  test("an unknown project is not found", async () => {
    expect(await source.load("nope")).toBeNull();
    expect(await source.load("")).toBeNull();
  });

  test("a known project is the chat with a constant version", async () => {
    const item = await source.load(known);
    expect(item?.title).toBe("Chat");
    expect(item?.version).toBe("chat");
    expect(item?.ref).toEqual({ kind: "chat", id: known });
  });

  test("watch never fires and unsubscribes cleanly", () => {
    let fired = 0;
    const off = source.watch(known, () => (fired += 1));
    off();
    expect(fired).toBe(0);
  });
});
