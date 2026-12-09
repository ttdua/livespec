import { afterEach, describe, expect, test } from "bun:test";
import { buildLibrary, p1, recordingTracer, stdioServer } from "./test-support.ts";

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0)) await c();
});

describe("traced library", () => {
  test("Refused opt-in is traced", async () => {
    const tracer = recordingTracer();
    const b = await buildLibrary({ tracer });
    cleanups.push(() => b.dispose());
    const r = await b.library.optIn(p1, "nope");
    expect(!r.ok && r.error.code).toBe("server-not-found");
    const span = tracer.spans.find((s) => s.name === "mcp_library.optIn");
    expect(span?.attributes["error.code"]).toBe("server-not-found");
  });

  test("Successful command has a span without error.code", async () => {
    const tracer = recordingTracer();
    const b = await buildLibrary({ tracer });
    cleanups.push(() => b.dispose());
    await b.library.addServer(stdioServer("docs"));
    const span = tracer.spans.find((s) => s.name === "mcp_library.addServer");
    expect(span?.attributes["error.code"]).toBeUndefined();
  });
});
