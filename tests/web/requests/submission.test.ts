import { describe, expect, test } from "bun:test";
import { submitWithStack } from "../../../apps/web/src/lib/features/requests/domain.ts";

/** A stack with one stream whose `reconnect` returns `reconnected`; `log` holds what happened. */
function setup(answer: () => Promise<boolean>, reconnected: Promise<void> = Promise.resolve()) {
  const log: string[] = [];
  const watch = {
    reconnect: () => {
      log.push("reconnect");
      return reconnected;
    },
  };
  const submit = () =>
    submitWithStack(
      {
        submit: () => ({
          updates: (...watches: (typeof watch)[]) => {
            log.push(`submit with ${watches.length}`);
            return answer();
          },
        }),
      },
      {
        mutations: {
          run: async (key, mutation) => {
            log.push(`cover ${key}`);
            try {
              return await mutation();
            } finally {
              log.push("covered");
            }
          },
        },
        watches: () => [watch],
      },
    );
  return { log, submit };
}

describe("submit of a form in a dialog", () => {
  test("an accepted one asks for the open streams and reconnects nothing itself", async () => {
    const { log, submit } = setup(async () => true);

    expect(await submit()).toBe("accepted");
    expect(log).toEqual(["cover stack", "submit with 1", "covered"]);
  });

  test("a refused one reconnects the streams after the cover ended, without waiting", async () => {
    const { log, submit } = setup(async () => false, new Promise(() => undefined));

    expect(await submit()).toBe("refused");
    expect(log).toEqual(["cover stack", "submit with 1", "covered", "reconnect"]);
  });

  test("a failed reconnect stays a refusal", async () => {
    const { submit } = setup(async () => false, Promise.reject(new Error("offline")));

    expect(await submit()).toBe("refused");
  });

  test("Failed submit keeps the input: it is reported, not thrown", async () => {
    const { log, submit } = setup(() => Promise.reject(new Error("offline")));

    expect(await submit()).toBe("failed");
    expect(log).not.toContain("reconnect");
  });
});
