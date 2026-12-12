import { expect, setDefaultTimeout, test } from "bun:test";
import { bodyOf } from "../support/helpers.ts";
import { IDLE_TIMEOUT_SECONDS } from "../../../apps/web/src/lib/server/daemon/serve-options.ts";
import { HEARTBEAT_INTERVAL_MS } from "../../../apps/web/src/lib/server/daemon/stream-heartbeat.ts";
import { launchServer, remoteUrl } from "../../support/web-binary.ts";

const IDLE_MS = IDLE_TIMEOUT_SECONDS * 1000 + 10_000;
setDefaultTimeout(IDLE_MS + 120_000);

const ATTENTION = "src/lib/features/shell/remote/attention.remote.ts";
const ITEM = "src/lib/features/dialogs/remote/item.remote.ts";
/** devalue for `[{ kind: "unknown", id: "a" }]`. */
const REFS = [[1], { kind: 2, id: 3 }, "unknown", "a"];

/** Reads a live stream in the background, counting SSE frames (split on a blank line). */
function watch(response: Response) {
  const seen = { data: 0, comments: 0, closed: false };
  const reader = bodyOf(response).getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  void (async () => {
    for (;;) {
      const chunk = await reader.read().catch(() => ({ done: true, value: undefined }));
      if (chunk.done) break;
      buffer += decoder.decode(chunk.value, { stream: true });
      const frames = buffer.split("\n\n");
      buffer = frames.pop() ?? "";
      for (const frame of frames) {
        if (frame.startsWith(": ")) seen.comments += 1;
        else if (frame.startsWith("data: ")) seen.data += 1;
      }
    }
    seen.closed = true;
  })();
  return { seen, cancel: () => reader.cancel().catch(() => undefined) };
}

/**
 * The compiled binary registers no dialog kind and no attention source, and no HTTP path
 * publishes a `request.opened` event or changes an item, so a data change cannot be caused from
 * outside. The test proves the connection half of the scenario instead: both live streams stay
 * open past the idle timeout and keep receiving comments, so a later change has a live
 * connection to travel on. Delivery of the change itself is unit-tested (live-value tests).
 */
test("live streams stay open and alive past the connection idle timeout", async () => {
  const server = await launchServer();
  try {
    const abort = new AbortController();
    const open = (url: URL) =>
      fetch(url, { headers: { accept: "text/event-stream" }, signal: abort.signal });
    const waiting = watch(await open(remoteUrl(server.base, ATTENTION, "waitingForYou", ["p1"])));
    const items = watch(await open(remoteUrl(server.base, ITEM, "watchItems", REFS)));

    await Bun.sleep(IDLE_MS);

    const minHeartbeats = Math.floor(IDLE_MS / HEARTBEAT_INTERVAL_MS) - 1;
    for (const stream of [waiting, items]) {
      expect(stream.seen.data).toBeGreaterThanOrEqual(1);
      expect(stream.seen.closed).toBe(false);
      expect(stream.seen.comments).toBeGreaterThanOrEqual(minHeartbeats);
    }
    abort.abort();
    await waiting.cancel();
    await items.cancel();
  } finally {
    await server.dispose();
  }
});
