import { afterEach, describe, expect, test } from "bun:test";
import { parsePort } from "../../apps/web/src/lib/server/port.ts";
import { createShutdown } from "../../apps/web/src/lib/server/shutdown.ts";

describe("parsePort", () => {
  test("unset or empty selects an OS-assigned port", () => {
    expect(parsePort(undefined)).toBe(0);
    expect(parsePort("")).toBe(0);
  });

  test("accepts an integer port", () => {
    expect(parsePort("4173")).toBe(4173);
  });

  test.each(["abc", "-1", "65536", "1.5"])("rejects %p", (value) => {
    expect(() => parsePort(value)).toThrow(/Invalid LIVESPEC_PORT/);
  });
});

describe("createShutdown", () => {
  const events = process as NodeJS.EventEmitter;
  let listener: ((reason: unknown) => void) | undefined;

  afterEach(() => {
    if (listener) events.off("sveltekit:shutdown", listener);
    listener = undefined;
  });

  function fakeServer() {
    let release = () => {};
    let stops = 0;
    const server = {
      stop: () => {
        stops++;
        return new Promise<void>((resolve) => {
          release = resolve;
        });
      },
    };
    return { server, release: () => release(), stops: () => stops };
  }

  test("the first call stops the server and exits 0", async () => {
    const fake = fakeServer();
    const codes: number[] = [];
    const shutdown = createShutdown(fake.server, (code) => codes.push(code));

    const done = shutdown("SIGTERM");
    expect(fake.stops()).toBe(1);
    fake.release();
    await done;

    expect(codes).toEqual([0]);
  });

  test("a second call while stopping exits 1 first", async () => {
    const fake = fakeServer();
    const codes: number[] = [];
    const shutdown = createShutdown(fake.server, (code) => codes.push(code));

    const first = shutdown("SIGINT");
    await shutdown("SIGINT");
    expect(codes).toEqual([1]);
    expect(fake.stops()).toBe(1);

    fake.release();
    await first;
    expect(codes[0]).toBe(1);
  });

  test("emits sveltekit:shutdown with the reason", async () => {
    const fake = fakeServer();
    const reasons: unknown[] = [];
    listener = (reason) => reasons.push(reason);
    events.on("sveltekit:shutdown", listener);
    const shutdown = createShutdown(fake.server, () => {});

    const done = shutdown("SIGTERM");
    fake.release();
    await done;

    expect(reasons).toEqual(["SIGTERM"]);
  });
});
