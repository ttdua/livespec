import { expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { specsVersions } from "../../../apps/web/src/lib/features/specs/server/specs-versions.ts";
import { P, SEED, seedCapability, setup } from "./support.ts";

const other = idOf("project", "other");

function publishDelta(s: ReturnType<typeof setup>, projectId: typeof P) {
  return s.bus.publish([
    {
      id: idOf("event", "e1"),
      type: "doc.locks-changed",
      occurredAt: new Date(0),
      projectId,
      payload: { changeId: SEED },
    },
  ]);
}

const tick = () => new Promise((r) => setTimeout(r, 5));

test("yields the first value and re-yields when its own project changes", async () => {
  const s = setup();
  const { reqs } = await seedCapability(s, 1);
  const abort = new AbortController();
  const stream = specsVersions(s.service, s.bus, P, abort.signal);
  const first = await stream.next();
  expect(first.value).toBe(await s.service.version(P));
  await s.write({
    projectId: P,
    changeId: idOf("change", "tighten"),
    op: "remove",
    itemId: reqs[0]!,
  });
  const second = await stream.next();
  expect(second.value).not.toBe(first.value);
  abort.abort();
});

test("another project's event causes no version read", async () => {
  const s = setup();
  await seedCapability(s, 1);
  const abort = new AbortController();
  let reads = 0;
  const stream = specsVersions(
    {
      version: async (p) => {
        reads++;
        return s.service.version(p);
      },
    },
    s.bus,
    P,
    abort.signal,
  );
  await stream.next();
  await publishDelta(s, other);
  await tick();
  expect(reads).toBe(1);
  abort.abort();
});

test("abort removes the subscriptions", async () => {
  const s = setup();
  const abort = new AbortController();
  let reads = 0;
  const stream = specsVersions(
    {
      version: async () => {
        reads++;
        return "v";
      },
    },
    s.bus,
    P,
    abort.signal,
  );
  await stream.next();
  const pending = stream.next();
  abort.abort();
  expect((await pending).done).toBe(true);
  await publishDelta(s, P);
  await tick();
  expect(reads).toBe(1);
});
