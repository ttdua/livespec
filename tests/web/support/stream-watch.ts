import { bodyOf } from "./helpers.ts";

/** How a live stream stopped. */
export interface StreamEnd {
  /** `ended` when the server closed the stream, `failed` when reading it broke. */
  readonly how: "ended" | "failed";
  /** Milliseconds from the start of the watch to the stop. */
  readonly afterMs: number;
  /** The read error, only when `how` is `failed`. */
  readonly error?: string;
}

export interface WatchedStream {
  /** Frames counted so far; `end` stays `undefined` while the stream is open. */
  readonly seen: { data: number; comments: number; end: StreamEnd | undefined };
  /** Stops reading; never rejects. */
  cancel(): Promise<void>;
}

/** Reads a live stream in the background, counting SSE frames (split on a blank line). */
export function watchStream(response: Response): WatchedStream {
  const seen: WatchedStream["seen"] = { data: 0, comments: 0, end: undefined };
  const reader = bodyOf(response).getReader();
  const decoder = new TextDecoder();
  const startedAt = performance.now();
  const afterMs = () => Math.round(performance.now() - startedAt);
  let buffer = "";
  const read = async () => {
    try {
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        buffer += decoder.decode(chunk.value, { stream: true });
        const frames = buffer.split("\n\n");
        buffer = frames.pop() ?? "";
        for (const frame of frames) {
          if (frame.startsWith(": ")) seen.comments += 1;
          else if (frame.startsWith("data: ")) seen.data += 1;
        }
      }
      seen.end = { how: "ended", afterMs: afterMs() };
    } catch (error) {
      seen.end = { how: "failed", afterMs: afterMs(), error: String(error) };
    }
  };
  void read();
  return { seen, cancel: () => reader.cancel().catch(() => undefined) };
}

/** Says whether a server process still runs, and what it wrote to stderr. */
export function serverState(
  proc: Pick<Bun.Subprocess, "exitCode" | "signalCode">,
  stderr: string,
): string {
  const stopped = proc.signalCode ?? proc.exitCode;
  const state = stopped === null ? "running" : `exited (${stopped})`;
  return `server ${state}; stderr: ${stderr.trim() || "empty"}`;
}
