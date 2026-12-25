import { expect, test } from "bun:test";
import { coalesced } from "../../../apps/web/src/lib/features/chat/domain/coalesced.ts";

const settled = () => new Promise<void>((done) => setImmediate(done));

/** A run the test ends by hand. */
function manualRun() {
  const started: PromiseWithResolvers<void>[] = [];
  const run = () => {
    const gate = Promise.withResolvers<void>();
    started.push(gate);
    return gate.promise;
  };
  return { run, started };
}

test("five calls during a run lead to one more run", async () => {
  const { run, started } = manualRun();
  const call = coalesced(run);
  call();
  for (let change = 0; change < 5; change += 1) call();
  expect(started).toHaveLength(1);
  started[0]?.resolve();
  await settled();
  expect(started).toHaveLength(2);
  started[1]?.resolve();
  await settled();
  expect(started).toHaveLength(2);
});

test("a call after the runs ended starts a run at once", async () => {
  const { run, started } = manualRun();
  const call = coalesced(run);
  call();
  started[0]?.resolve();
  await settled();
  call();
  expect(started).toHaveLength(2);
});

test("a rejected run does not stop the following one", async () => {
  const { run, started } = manualRun();
  const call = coalesced(run);
  call();
  call();
  started[0]?.reject(new Error("refresh failed"));
  await settled();
  expect(started).toHaveLength(2);
});

test("a run that throws synchronously does not stop later runs", async () => {
  let runs = 0;
  const call = coalesced(() => {
    runs += 1;
    if (runs === 1) throw new Error("refresh failed");
    return Promise.resolve();
  });
  call();
  await settled();
  call();
  expect(runs).toBe(2);
});
