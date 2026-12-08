import { describe, expect, test } from "bun:test";
import { DEFAULT_PORT, listen } from "../../../apps/web/src/lib/server/daemon/listen.ts";

function fakeServe(busy: readonly number[], code = "EADDRINUSE") {
  const tried: number[] = [];
  const serve = (port: number) => {
    tried.push(port);
    if (busy.includes(port)) {
      throw Object.assign(new Error("in use"), { code });
    }
    return { port };
  };
  return { serve, tried };
}

describe("listen", () => {
  test("DEFAULT_PORT is 4317", () => {
    expect(DEFAULT_PORT).toBe(4317);
  });

  test("nothing busy: tries only 4317", () => {
    const { serve, tried } = fakeServe([]);
    const server = listen({ port: undefined, serve });
    expect(server.port).toBe(4317);
    expect(tried).toEqual([4317]);
  });

  test("4317 busy: throws naming 4317, tries nothing else", () => {
    const { serve, tried } = fakeServe([4317]);
    expect(() => listen({ port: undefined, serve })).toThrow(/4317/);
    expect(tried).toEqual([4317]);
  });

  test("requested port in use: throws naming the port, tries only that port", () => {
    const { serve, tried } = fakeServe([5000]);
    expect(() => listen({ port: 5000, serve })).toThrow(/5000/);
    expect(tried).toEqual([5000]);
  });

  test("non-EADDRINUSE error is rethrown", () => {
    const { serve, tried } = fakeServe([4317], "EACCES");
    expect(() => listen({ port: undefined, serve })).toThrow("in use");
    expect(tried).toEqual([4317]);
  });
});
