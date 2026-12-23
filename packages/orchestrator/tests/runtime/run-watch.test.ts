import { rm } from "node:fs/promises";
import { afterEach, describe, expect, test } from "bun:test";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/chord/context";
import { fauxAssistantMessage } from "@earendil-works/pi-ai/providers/faux";
import { LiveDoc } from "@earendil-works/pi-durable";
import { runFailedText } from "../../src/domain/texts.ts";
import { setupRuntime, type RuntimeKit } from "../testing/runtime-kit.ts";
import { P1 } from "../testing/testbed.ts";
import { createRunWatch } from "../../src/runtime/run-watch.ts";

let kit: RuntimeKit | undefined;
afterEach(async () => {
  await kit?.dispose();
  kit = undefined;
});

const modelError = () =>
  fauxAssistantMessage("", { stopReason: "error", errorMessage: "bad request" });

async function settled(k: RuntimeKit) {
  const c = await k.runtime.conversationFor(P1);
  await c.waitForIdle(ctx);
  await k.runtime.settled();
  return c;
}

async function orchestratorTexts(k: RuntimeKit): Promise<string[]> {
  const page = await k.chat.page(P1, { limit: 50 });
  return page.filter((m) => m.author === "orchestrator").map((m) => m.text);
}

describe("run watch", () => {
  test("a failure shown after close is not handled", async () => {
    kit = await setupRuntime();
    const k = kit;
    k.model.faux.setResponses([modelError()]);
    // The in-process handling fails, so the failure stays in `pi.live` with its message unrouted.
    const { routeFallback, postOrchestratorMessage } = k.linked;
    const crash = async () => Promise.reject(new Error("stopped"));
    Object.assign(k.linked, { routeFallback: crash, postOrchestratorMessage: crash });
    await k.post("one", "k1");
    const c = await settled(k);
    Object.assign(k.linked, { routeFallback, postOrchestratorMessage });
    const failure = (await k.runtime.harness.snapshot(LiveDoc, c.id, ctx))?.runFailure;
    if (failure === undefined) throw new Error("the run left no failure");

    const calls: string[] = [];
    const watch = createRunWatch({
      harness: k.runtime.harness,
      chat: k.chat,
      routing: k.routing,
      logger: k.logger,
      service: {
        routeFallback: async (...args) => {
          calls.push("route");
          return routeFallback(...args);
        },
        postOrchestratorMessage: async (input) => {
          calls.push("post");
          return postOrchestratorMessage(input);
        },
      },
    });
    await watch.close();
    await watch.handleFailure(c.id, P1, failure);
    await Bun.sleep(0);
    expect(calls).toEqual([]);
    expect((await k.routing.get(P1, "msg-1")).ok).toBe(false);
  });

  test("a recreated pi file does not dedupe a new failure against the old file's message", async () => {
    kit = await setupRuntime();
    const k = kit;
    k.model.faux.setResponses([modelError()]);
    await k.post("one", "k1");
    await settled(k);
    expect(await orchestratorTexts(k)).toEqual([runFailedText]);

    await k.runtime.close();
    for (const suffix of ["", "-wal", "-shm"]) await rm(k.piDbPath + suffix, { force: true });
    await k.db.deleteFrom("orchestrator_conversations").execute();
    await k.reopen();
    // The new file counts its tasks from the start again: the same task id as the first failure.
    k.model.faux.setResponses([modelError()]);
    await k.post("two", "k2");
    await settled(k);
    expect(await orchestratorTexts(k)).toEqual([runFailedText, runFailedText]);
  });
});
