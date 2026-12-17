import { expect, test } from "bun:test";
import { createMutationCover } from "../../../apps/web/src/lib/features/chat/domain/mutation-cover.ts";

/** A `defer` the test runs by hand, standing in for "after the response was applied". */
function manual() {
  const queue: (() => void)[] = [];
  return {
    defer: (f: () => void) => queue.push(f),
    flush: () => queue.splice(0).forEach((f) => f()),
  };
}

test("a project is covered while its mutation runs and until the deferred release", async () => {
  const later = manual();
  const cover = createMutationCover(later.defer);
  expect(cover.covered("p1")).toBe(false);
  let finish = (): void => undefined;
  const run = cover.run("p1", () => new Promise<string>((done) => (finish = () => done("ok"))));
  expect(cover.covered("p1")).toBe(true);
  expect(cover.covered("p2")).toBe(false);
  finish();
  expect(await run).toBe("ok");
  // The response's versions may still be applied after the promise resolved.
  expect(cover.covered("p1")).toBe(true);
  later.flush();
  expect(cover.covered("p1")).toBe(false);
});

test("a failed mutation releases the project too", async () => {
  const later = manual();
  const cover = createMutationCover(later.defer);
  await expect(cover.run("p1", () => Promise.reject(new Error("refused")))).rejects.toThrow(
    "refused",
  );
  later.flush();
  expect(cover.covered("p1")).toBe(false);
});

test("overlapping mutations keep the project covered until both are released", async () => {
  const later = manual();
  const cover = createMutationCover(later.defer);
  await Promise.all([cover.run("p1", async () => 1), cover.run("p1", async () => 2)]);
  later.flush();
  expect(cover.covered("p1")).toBe(false);
});
