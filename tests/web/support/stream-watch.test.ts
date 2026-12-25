import { describe, expect, test } from "bun:test";
import { serverState, watchStream } from "./stream-watch.ts";

/** A watched stream the test feeds through its controller. */
function fedStream() {
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({
    start(started) {
      controller = started;
    },
  });
  const stream = watchStream(new Response(body));
  const send = (text: string) => controller.enqueue(new TextEncoder().encode(text));
  return { stream, controller, send };
}

const settled = () => new Promise<void>((done) => setImmediate(done));

describe("watchStream", () => {
  test("counts data and comment frames, also when a frame arrives in two chunks", async () => {
    const { stream, send } = fedStream();

    send("data: 1\n\n: heart");
    send("beat\n\ndata: 2\n\n");
    await settled();

    expect(stream.seen).toEqual({ data: 2, comments: 1, end: undefined });
    await stream.cancel();
  });

  test("names a stream the server ended", async () => {
    const { stream, controller } = fedStream();

    controller.close();
    await settled();

    expect(stream.seen.end).toEqual({ how: "ended", afterMs: expect.any(Number) });
  });

  test("keeps the error of a stream that broke", async () => {
    const { stream, controller } = fedStream();

    controller.error(new Error("socket closed"));
    await settled();

    expect(stream.seen.end).toEqual({
      how: "failed",
      afterMs: expect.any(Number),
      error: "Error: socket closed",
    });
  });
});

test.each([
  [{ exitCode: null, signalCode: null }, "", "server running; stderr: empty"],
  [{ exitCode: 1, signalCode: null }, "boom\n", "server exited (1); stderr: boom"],
  [
    { exitCode: null, signalCode: "SIGKILL" as const },
    "",
    "server exited (SIGKILL); stderr: empty",
  ],
])("describes a server process %j", (proc, stderr, expected) => {
  expect(serverState(proc, stderr)).toBe(expected);
});
