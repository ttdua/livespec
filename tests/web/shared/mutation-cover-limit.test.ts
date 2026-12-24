import { expect, test } from "bun:test";
import {
  COVER_LIMIT_MS,
  createMutationCover,
} from "../../../apps/web/src/lib/shared/domain/mutation-cover.ts";

/** A cover whose limits pass only through `pass`. */
function setup() {
  const timers = new Set<{ ms: number; f: () => void }>();
  const cover = createMutationCover<number>(
    (release) => release(),
    (ms, f) => {
      const timer = { ms, f };
      timers.add(timer);
      return () => void timers.delete(timer);
    },
  );
  const released: (number | undefined)[] = [];
  cover.onRelease("p", (baseline) => released.push(baseline));
  return {
    cover,
    released,
    timers,
    pass() {
      const due = [...timers];
      timers.clear();
      for (const { f } of due) f();
    },
    command(carried = 1) {
      const call = Promise.withResolvers<string>();
      return {
        ...call,
        done: cover.run(
          "p",
          () => call.promise,
          () => carried,
        ),
      };
    },
  };
}

test("a mutation without an answer covers only up to the limit", () => {
  const t = setup();
  void t.command();
  expect([...t.timers].map(({ ms }) => ms)).toEqual([COVER_LIMIT_MS]);
  expect(t.cover.covered("p")).toBe(true);
  t.pass();
  expect(t.cover.covered("p")).toBe(false);
  expect(t.released).toEqual([undefined]);
});

test("a late answer and a late refusal still reach the caller, without a second release", async () => {
  const t = setup();
  const [answered, refused] = [t.command(), t.command()];
  t.pass();
  answered.resolve("ok");
  expect(await answered.done).toBe("ok");
  refused.reject(new Error("refused"));
  await expect(refused.done).rejects.toThrow("refused");
  expect(t.released).toEqual([undefined]);
});

test("a late answer leaves no baseline to the next mutation, which covers as usual", async () => {
  const t = setup();
  const late = t.command(1);
  t.pass();
  const next = t.command(2);
  late.resolve("late");
  await late.done;
  expect(t.cover.covered("p")).toBe(true);
  next.reject(new Error("refused"));
  await expect(next.done).rejects.toThrow("refused");
  expect(t.cover.covered("p")).toBe(false);
  expect(t.released).toEqual([undefined, undefined]);
});

test("an answer in time ends the limit", async () => {
  const t = setup();
  const command = t.command();
  command.resolve("ok");
  await command.done;
  expect(t.timers.size).toBe(0);
  expect(t.released).toEqual([1]);
});
