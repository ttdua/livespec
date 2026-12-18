import { describe, expect, test } from "bun:test";
import { domainError, err, idOf, ok } from "@livespec/contracts";
import { InMemoryEventBus } from "@livespec/contracts/fakes";
import { createChatItemSource } from "../../../apps/web/src/lib/features/chat/server/chat-item-source.ts";

const known = "p1";
const bus = new InMemoryEventBus();
const source = createChatItemSource(
  {
    get: async (id) =>
      id === known ? ok({} as never) : err(domainError("project-not-found", "no")),
  },
  bus,
);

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

  test("watch fires when its project is removed, not on other projects or messages", async () => {
    let fired = 0;
    const off = source.watch(known, () => (fired += 1));
    const publish = (type: "project.removed" | "chat.message-posted", project: string, n: number) =>
      bus.publish([
        {
          id: idOf("event", `e${n}`),
          type,
          occurredAt: new Date(0),
          projectId: idOf("project", project),
          payload: {},
        },
        // oxlint-disable-next-line typescript/consistent-type-assertions, typescript/no-unsafe-type-assertion -- test fixture: payload content is irrelevant here
      ] as never);
    await publish("chat.message-posted", known, 1);
    await publish("project.removed", "other", 2);
    expect(fired).toBe(0);
    await publish("project.removed", known, 3);
    expect(fired).toBe(1);
    off();
    await publish("project.removed", known, 4);
    expect(fired).toBe(1);
  });
});
