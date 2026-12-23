import { expect, test } from "bun:test";
import type { Logger } from "@livespec/contracts";
import { SESSION_RUBRIC } from "../../src/domain/rubric.ts";
import { buildKit, context, ref, rulesSession, sessionRequest } from "../testing/service-kit.ts";
import { defined } from "../testing/defined.ts";
import { entryOf } from "../testing/store-contract.ts";
import { createSystemOneDecider } from "../../src/server/system-one-client.ts";

const noLog = () => {};
const logger: Logger = {
  debug: noLog,
  info: noLog,
  warn: noLog,
  error: noLog,
  child: () => logger,
};

const A = ref("model-a");
const B = ref("model-b");
const idA = `${A.agentId}/${A.modelId}`;
const idB = `${B.agentId}/${B.modelId}`;
const brief = {
  kind: "change-main",
  name: "orders-migration",
  summary: "Add a database migration that splits the orders table",
} as const;

test("Migration brief reaches the entry with the data scores", async () => {
  const bodies: string[] = [];
  const answer = {
    answers: {
      tier: { type: "score", score: 1, probabilities: { "0": 0.05, "1": 0.65, "2": 0.3 } },
      model: { type: "choice", choice: idB, probabilities: { [idA]: 0.2, [idB]: 0.8 } },
      effort: {
        type: "score",
        score: 1,
        probabilities: { "0": 0.1, "1": 0.6, "2": 0.2, "3": 0.1 },
      },
    },
  };
  const entry = entryOf("A", 0);
  const systemOne = createSystemOneDecider({
    entry,
    env: () => "k",
    logger,
    transport: {
      fetch: async (_url, init) => {
        bodies.push(JSON.stringify(JSON.parse(init.body as string)));
        return new Response(JSON.stringify(answer));
      },
    },
  });
  const k = await buildKit({ entryIds: ["A"], port: () => systemOne });
  const request = sessionRequest({
    role: "main",
    needs: [{ tag: "specification", weight: "core" }],
    brief,
    candidates: [
      { model: A, tier: "broad", scores: { data: 0.3 } },
      { model: B, tier: "broad", scores: { data: 0.9 } },
    ],
    offeredTiers: ["basic", "broad", "deep"],
    offeredEfforts: ["low", "medium", "high", "xhigh"],
  });

  const r = await k.list.decideSession(request, context(), () => rulesSession());

  const state = defined(JSON.parse(defined(bodies[0]))).state;
  expect(state.work).toEqual(brief);
  expect(state.tags.data).toBe(SESSION_RUBRIC.tags.data);
  expect(state.candidates.map((c: { scores: { data: number } }) => c.scores.data)).toEqual([
    0.3, 0.9,
  ]);
  expect(state.candidates.map((c: { fit: number }) => c.fit)).toEqual([0, 0]);
  expect(r.ok && r.value.value.model).toEqual(B);
  expect(r.ok && r.value.value.tier).toBe("broad");
});
