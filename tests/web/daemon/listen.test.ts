import { describe, expect, test } from "bun:test";
import { listen, PREFERRED_PORTS } from "../../../apps/web/src/lib/server/daemon/listen.ts";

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
  test("PREFERRED_PORTS is 4317 through 4326", () => {
    expect(PREFERRED_PORTS).toEqual([4317, 4318, 4319, 4320, 4321, 4322, 4323, 4324, 4325, 4326]);
  });

  test("nothing busy: tries only 4317", () => {
    const { serve, tried } = fakeServe([]);
    const server = listen({ port: undefined, serve });
    expect(server.port).toBe(4317);
    expect(tried).toEqual([4317]);
  });

  test("4317 busy: falls through to 4318", () => {
    const { serve, tried } = fakeServe([4317]);
    const server = listen({ port: undefined, serve });
    expect(server.port).toBe(4318);
    expect(tried).toEqual([4317, 4318]);
  });

  test("4317 through 4326 busy: last try is port 0", () => {
    const busy = [...PREFERRED_PORTS];
    const { serve, tried } = fakeServe(busy);
    const server = listen({ port: undefined, serve });
    expect(server.port).toBe(0);
    expect(tried.at(-1)).toBe(0);
    expect(tried).toEqual([...PREFERRED_PORTS, 0]);
  });

  test("requested port in use: throws naming the port, tries only that port", () => {
    const { serve, tried } = fakeServe([5000]);
    expect(() => listen({ port: 5000, serve })).toThrow(/5000/);
    expect(tried).toEqual([5000]);
  });

  test("non-EADDRINUSE error is rethrown without further tries", () => {
    const { serve, tried } = fakeServe([4317], "EACCES");
    expect(() => listen({ port: undefined, serve })).toThrow("in use");
    expect(tried).toEqual([4317]);
  });
});
