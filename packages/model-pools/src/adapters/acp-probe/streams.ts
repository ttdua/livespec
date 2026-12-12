import { ProbeFailure } from "./map-error.ts";

export type GuardedStdout = {
  readable: ReadableStream<Uint8Array>;
  /** Resolves once stdout has been fully passed through (and its last partial line checked). */
  ended: Promise<void>;
};

export function fileSinkStream(sink: Bun.FileSink): WritableStream<Uint8Array> {
  return new WritableStream<Uint8Array>({
    async write(chunk) {
      void sink.write(chunk);
      await sink.flush();
    },
    async close() {
      await sink.end();
    },
  });
}

/** Passes bytes through and reports the first stdout line (complete, or partial at end) that is not JSON. */
export function guardJsonLines(
  source: ReadableStream<Uint8Array>,
  onGarbage: (failure: ProbeFailure) => void,
): GuardedStdout {
  const decoder = new TextDecoder();
  let pending = "";
  let markEnded: () => void = () => {};
  const ended = new Promise<void>((resolve) => {
    markEnded = resolve;
  });
  const check = (line: string) => {
    const text = line.trim();
    if (text === "") return;
    try {
      JSON.parse(text);
    } catch {
      onGarbage(
        new ProbeFailure("protocol-error", `agent wrote non-JSON to stdout: ${text.slice(0, 200)}`),
      );
    }
  };
  const guard = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      pending += decoder.decode(chunk, { stream: true });
      const lines = pending.split("\n");
      pending = lines.pop() ?? "";
      for (const line of lines) check(line);
      controller.enqueue(chunk);
    },
    flush() {
      check(pending + decoder.decode());
      markEnded();
    },
  });
  return { readable: source.pipeThrough(guard), ended };
}
