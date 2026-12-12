import { afterEach } from "bun:test";
import type { InputId, SessionId } from "@livespec/contracts";
import type { InputClass } from "../src/domain/values.ts";
import { primerInputId, setupInputs, type InputsTestbed } from "../src/testing.ts";

/** Test-only helpers shared by the delivery, read-tracking and transfer tests. */

/** Registers disposal of the testbed after each test and returns a setup function. */
export function testbeds(): (opts?: Parameters<typeof setupInputs>[0]) => Promise<InputsTestbed> {
  let current: InputsTestbed | undefined;
  afterEach(async () => {
    await current?.dispose();
    current = undefined;
  });
  return async (opts = {}) => (current = await setupInputs(opts));
}

export const must = <T>(r: { ok: true; value: T } | { ok: false; error: { code: string } }): T => {
  if (!r.ok) throw new Error(`unexpected ${r.error.code}`);
  return r.value;
};

let keys = 0;
export async function enqueue(
  t: Pick<InputsTestbed, "queue">,
  s: SessionId,
  cls: InputClass,
): Promise<InputId> {
  keys += 1;
  const { input } = must(
    await t.queue.enqueue({
      projectId: "p-1",
      sessionId: s,
      class: cls,
      text: `${cls} ${keys}`,
      idempotencyKey: `test:${keys}`,
    }),
  );
  return input.id;
}

/** Input ids the fake received for `s`, without the primer that made it running. */
export const received = (t: Pick<InputsTestbed, "port">, s: SessionId): InputId[] =>
  t.port
    .delivered(s)
    .map((d) => d.inputId)
    .filter((id) => id !== primerInputId(s));

export const stateOf = async (t: Pick<InputsTestbed, "queue">, id: InputId) =>
  must(await t.queue.get(id)).state;

export const kindsOf = async (t: Pick<InputsTestbed, "queue">, id: InputId) =>
  must(await t.queue.history(id)).map((h) => h.kind);

/** Narrows a value a test has just established is present. */
export function defined<T>(value: T | undefined): T {
  if (value === undefined) throw new Error("expected a value");
  return value;
}
