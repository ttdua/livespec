import { describe, expect, test } from "bun:test";
import { createWriteQueue } from "../../../apps/web/src/lib/features/dialogs/domain.ts";

/** A queue whose writes end only when the test ends them; `log` holds their starts and ends. */
function setup() {
  const queue = createWriteQueue();
  const log: string[] = [];
  const start = (name: string) => {
    const { promise, resolve, reject } = Promise.withResolvers<void>();
    const done = queue.run(async () => {
      log.push(`${name} starts`);
      await promise;
      log.push(`${name} ends`);
    });
    return { done, resolve, reject };
  };
  return { log, start };
}

/** Lets every promise job that can run do so. */
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

describe("writes of a draft", () => {
  test("a clear waits for a save that resolves late", async () => {
    const { log, start } = setup();
    const save = start("save");
    const clear = start("clear");
    await settle();
    expect(log).toEqual(["save starts"]);

    save.resolve();
    clear.resolve();
    await clear.done;
    expect(log).toEqual(["save starts", "save ends", "clear starts", "clear ends"]);
  });

  test("a clear runs after a save that rejects, and the save still reports it", async () => {
    const { log, start } = setup();
    const save = start("save");
    const clear = start("clear");
    await settle();
    expect(log).toEqual(["save starts"]);

    save.reject(new Error("offline"));
    clear.resolve();

    expect(await save.done.catch(String)).toBe("Error: offline");
    await clear.done;
    expect(log).toEqual(["save starts", "clear starts", "clear ends"]);
  });

  test("an edit during a clear is saved after it, also when the clear fails", async () => {
    for (const end of ["resolve", "reject"] as const) {
      const { log, start } = setup();
      const clear = start("clear");
      const cleared = clear.done.catch(() => undefined);
      await settle();
      const save = start("save");
      await settle();
      expect(log).toEqual(["clear starts"]);

      clear[end](undefined);
      save.resolve();
      await cleared;
      await save.done;
      expect(log.slice(-2)).toEqual(["save starts", "save ends"]);
    }
  });
});
