import { describe, expect, test } from "bun:test";
import { createLiveFollower } from "../../../apps/web/src/lib/features/dialogs/domain.ts";
import { createOncePerFlush } from "../../../apps/web/src/lib/features/references/domain/once-per-flush.ts";
import { createMutationCover } from "../../../apps/web/src/lib/shared/domain/mutation-cover.ts";

/** Lets every queued microtask run. */
const settle = () => new Promise<void>((done) => setImmediate(done));

function setup() {
  const once = createOncePerFlush();
  const reads: string[] = [];
  const read = (key: string) =>
    once(key, () => {
      reads.push(key);
      return Promise.resolve();
    });
  return { read, reads };
}

describe("createOncePerFlush", () => {
  test("calls of one synchronous run share the read of their key", () => {
    const { read, reads } = setup();
    const first = read("a");
    expect(read("a")).toBe(first);
    void read("b");
    expect(reads).toEqual(["a", "b"]);
  });

  test("a call after the read was sent starts a new read", async () => {
    const { read, reads } = setup();
    const afterSend = new Promise<void>((done) =>
      setTimeout(() => {
        void read("a");
        done();
      }, 0),
    );
    void read("a");
    await afterSend;
    expect(reads).toEqual(["a", "a"]);
  });

  test("followers released together by one cover share the read", async () => {
    const { read, reads } = setup();
    const cover = createMutationCover<void>((release) => release());
    const command = Promise.withResolvers<void>();
    const done = cover.run(
      "stack",
      () => command.promise,
      () => undefined,
    );
    for (const follower of [1, 2, 3].map(() =>
      createLiveFollower({
        shown: () => "1",
        refresh: () => read("a"),
        cover: {
          covered: () => cover.covered("stack"),
          onRelease: (listener) => cover.onRelease("stack", listener),
        },
        after: () => () => {},
      }),
    ))
      follower.observe("2", false);
    await settle();
    expect(reads).toEqual([]);
    command.resolve();
    await done;
    await settle();
    expect(reads).toEqual(["a"]);
  });
});
