import { expect, test } from "bun:test";
import { createRefreshGate } from "../../../apps/web/src/lib/features/timelines/domain.ts";

/** A gate over a refresh that ends only when the test says so. */
function controlled() {
  const calls: PromiseWithResolvers<void>[] = [];
  const gate = createRefreshGate(() => {
    const call = Promise.withResolvers<void>();
    calls.push(call);
    return call.promise;
  });
  return { gate, calls };
}

test("tokens during a refresh cause one more", async () => {
  const { gate, calls } = controlled();
  const done = gate.request("1");
  void gate.request("2");
  void gate.request("3");
  expect(calls).toHaveLength(1);
  calls[0]?.resolve();
  await calls[0]?.promise;
  await Promise.resolve();
  expect(calls).toHaveLength(2);
  calls[1]?.resolve();
  await done;
  expect(calls).toHaveLength(2);
});

test("the same token refreshes once", async () => {
  let runs = 0;
  const gate = createRefreshGate(async () => {
    runs += 1;
  });
  await gate.request("1");
  await gate.request("1");
  expect(runs).toBe(1);
  await gate.request("2");
  expect(runs).toBe(2);
});

test("a failed refresh runs again on the next token, also the same one", async () => {
  let runs = 0;
  const gate = createRefreshGate(async () => {
    runs += 1;
    if (runs === 1) throw new Error("offline");
  });
  await gate.request("1");
  expect(runs).toBe(1);
  await gate.request("1");
  expect(runs).toBe(2);
});

test("a token that arrived during a failed refresh is not lost", async () => {
  const { gate, calls } = controlled();
  const done = gate.request("1");
  void gate.request("2");
  calls[0]?.reject(new Error("offline"));
  await calls[0]?.promise.catch(() => undefined);
  await Promise.resolve();
  expect(calls).toHaveLength(2);
  calls[1]?.resolve();
  await done;
});

test("a token that arrives while a refresh is ending is not lost", async () => {
  // The number of microtasks between the end of `run` and the gate being idle is its own business.
  for (let gap = 0; gap < 8; gap++) {
    const seen: string[] = [];
    let latest = "1";
    const gate = createRefreshGate(async () => {
      seen.push(latest);
    });
    const first = gate.request("1");
    for (let i = 0; i < gap; i++) await Promise.resolve();
    latest = "2";
    await gate.request("2");
    await first;
    expect(seen.at(-1)).toBe("2");
  }
});

test("a refresh that throws at once does not block the next token", async () => {
  let runs = 0;
  const gate = createRefreshGate(() => {
    runs += 1;
    throw new Error("offline");
  });
  await gate.request("1");
  await gate.request("2");
  expect(runs).toBe(2);
});
