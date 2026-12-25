import { expect, test } from "bun:test";
import { OutputBuffer } from "../../src/verify/output-buffer.ts";
import { OutputPump } from "../../src/verify/output-pump.ts";
import { recordingLogger } from "../support/recording.ts";

const encoder = new TextEncoder();

/** Gives `chunks` one per read, then closes, or errors with `failure` when there is one. */
function streamOf(chunks: readonly string[], failure?: Error): ReadableStream<Uint8Array> {
  const rest = [...chunks];
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      const next = rest.shift();
      if (next !== undefined) controller.enqueue(encoder.encode(next));
      else if (failure === undefined) controller.close();
      else controller.error(failure);
    },
  });
}

test("a broken output stream keeps what was read and is logged without output", async () => {
  const buffer = new OutputBuffer([]);
  const logger = recordingLogger();
  const pump = new OutputPump(streamOf(["one"], new Error("two")), buffer, undefined, logger);
  await pump.run();
  expect(buffer.tail()).toBe("one");
  expect(logger.entries).toEqual([
    { level: "warn", msg: "verify output not read", fields: { error: "Error" } },
  ]);
  expect(JSON.stringify(logger.entries)).not.toMatch(/one|two/);
});

test("a throwing output listener loses no output and is logged once", async () => {
  const buffer = new OutputBuffer([]);
  const logger = recordingLogger();
  let calls = 0;
  const listener = () => {
    calls++;
    throw new RangeError("listener bug");
  };
  const pump = new OutputPump(streamOf(["a", "b", "c"]), buffer, listener, logger);
  await pump.run();
  expect(calls).toBe(3);
  expect(buffer.tail()).toBe("abc");
  expect(logger.entries).toEqual([
    { level: "warn", msg: "verify output listener failed", fields: { error: "RangeError" } },
  ]);
});
