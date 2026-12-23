import { afterEach } from "bun:test";
import type { InputId, SessionId } from "@livespec/contracts";
import { describeAgentSessionContract } from "@livespec/contracts/testing";
import { promptTexts, rig, until, type Rig } from "./test-support.ts";

const rigs: Rig[] = [];
afterEach(async () => {
  await Promise.all(rigs.splice(0).map((r) => r.dispose()));
});

describeAgentSessionContract("acp adapter", async () => {
  const r = await rig(
    {
      capabilities: { steering: true, resume: true, close: true },
      configOptions: [
        { id: "model", category: "model", current: "a/x", values: ["a/x"] },
        { id: "effort", category: "thought_level", current: "medium", values: ["medium", "high"] },
      ],
      defaultTurn: { hold: true },
    },
    { command: "pi-acp" },
  );
  rigs.push(r);
  const ids = new Map<string, InputId>();
  const preambles = new Map<SessionId, string>();
  const port = r.sessions;
  // The fake receives texts; map them back to the ids they were delivered with.
  const sessions: typeof port = {
    ...port,
    create: (req) => {
      if (req.preamble !== undefined) preambles.set(req.sessionId, req.preamble);
      return port.create(req);
    },
    deliver: async (id, input) => {
      const known = ids.has(input.text);
      ids.set(input.text, input.inputId);
      const result = await port.deliver(id, input);
      // The fake records requests as they arrive; wait for a new Input to land there.
      if (result.ok && !known)
        await until(() => received(id).some((x) => x.inputId === input.inputId));
      return result;
    },
  };
  /** Every received Input with the preamble its prompt carried. */
  const received = (id: SessionId) => {
    const preamble = preambles.get(id);
    const out: { inputId: InputId; preamble: string | undefined }[] = [];
    for (const blocks of [...promptTexts(r), ...promptTexts(r, "_session/steering")]) {
      const carried = preamble !== undefined && blocks[0] === preamble ? preamble : undefined;
      for (const text of carried === undefined ? blocks : blocks.slice(1)) {
        const inputId = ids.get(text);
        if (inputId !== undefined) out.push({ inputId, preamble: carried });
      }
    }
    return out;
  };
  return {
    sessions,
    request: (id) => r.request(id),
    holdStarts: () => r.silence("session/new", "session/resume"),
    finishTurn: async (_id, usage) => {
      r.finish(
        usage === undefined
          ? undefined
          : {
              inputTokens: usage.input,
              outputTokens: usage.output,
              cachedReadTokens: usage.cacheRead,
              cachedWriteTokens: usage.cacheWrite,
            },
      );
    },
    receivedInputs: (id) => received(id).map((x) => x.inputId),
    receivedPreambles: (id) => received(id).map((x) => x.preamble),
  };
});
