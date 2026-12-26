import { describe, expect, test } from "bun:test";
import { createOncePerTask } from "../../../apps/web/src/lib/features/references/domain/once-per-task.ts";

function setup() {
  const tasks: (() => void)[] = [];
  const reads: string[] = [];
  const once = createOncePerTask((next) => tasks.push(next));
  const read = (key: string) =>
    once(key, () => {
      reads.push(key);
      return Promise.resolve();
    });
  return { read, reads, nextTask: () => tasks.splice(0).forEach((task) => task()) };
}

describe("createOncePerTask", () => {
  test("calls of one task share the read of their key", () => {
    const { read, reads } = setup();
    const first = read("a");
    expect(read("a")).toBe(first);
    void read("b");
    expect(reads).toEqual(["a", "b"]);
  });

  test("the key is dropped before what the read defers, such as sending it", () => {
    const order: string[] = [];
    const tasks: (() => void)[] = [];
    const once = createOncePerTask((next) =>
      tasks.push(() => {
        order.push("dropped");
        next();
      }),
    );
    void once("a", () => {
      tasks.push(() => order.push("sent"));
      return Promise.resolve();
    });
    tasks.splice(0).forEach((task) => task());
    expect(order).toEqual(["dropped", "sent"]);
  });

  test("a later task reads again", () => {
    const { read, reads, nextTask } = setup();
    void read("a");
    nextTask();
    void read("a");
    expect(reads).toEqual(["a", "a"]);
  });
});
