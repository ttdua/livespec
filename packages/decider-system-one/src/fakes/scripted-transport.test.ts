import { expect, test } from "bun:test";
import { scriptedTransport } from "./scripted-transport.ts";

test("responses come back in queue order and calls are counted", async () => {
  const t = scriptedTransport(new Response("one"));
  t.enqueue(new Response("two"));
  expect(await (await t.fetch("https://a", {})).text()).toBe("one");
  expect(await (await t.fetch("https://b", {})).text()).toBe("two");
  expect(t.calls).toBe(2);
  expect(t.urls).toEqual(["https://a", "https://b"]);
});

test("an error in the queue rejects the call; an empty queue rejects too", async () => {
  const t = scriptedTransport(new Error("boom"));
  await expect(t.fetch("https://a", {})).rejects.toThrow("boom");
  await expect(t.fetch("https://a", {})).rejects.toThrow("queue empty");
  expect(t.calls).toBe(2);
});

test("a stalled call stays pending until its signal aborts", async () => {
  const t = scriptedTransport("stall");
  const controller = new AbortController();
  let settled = false;
  const pending = t.fetch("https://a", { signal: controller.signal });
  pending.then(
    () => (settled = true),
    () => (settled = true),
  );
  await new Promise((r) => setTimeout(r, 10));
  expect(settled).toBe(false);
  controller.abort();
  await expect(pending).rejects.toThrow("aborted");
  expect(settled).toBe(true);
});
