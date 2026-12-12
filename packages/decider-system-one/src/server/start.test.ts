import { describe, expect, test } from "bun:test";
import { buildKit, context, sessionAnswer, sessionRequest, ref } from "../testing/service-kit.ts";
import { defined } from "../testing/defined.ts";

const rules = () => ({ model: ref("m2"), effort: "low" as const, reason: "rules" });
const answer = { ...sessionAnswer };

describe("start reservation", () => {
  test("two decisions started together start at different entries (round-robin race)", async () => {
    const k = await buildKit();
    await k.store.setStrategy("round-robin");
    for (const id of ["A", "B", "C"]) k.decider(id).answerNext("session", answer);
    await Promise.all([
      k.list.decideSession(sessionRequest({ requestId: "r1" }), context(), rules),
      k.list.decideSession(sessionRequest({ requestId: "r2" }), context(), rules),
      k.list.decideSession(sessionRequest({ requestId: "r3" }), context(), rules),
    ]);
    const askedCounts = ["A", "B", "C"].map((id) => k.decider(id).requests.length);
    expect(askedCounts).toEqual([1, 1, 1]);
  });

  test("round-robin rotates the answering entry and wraps", async () => {
    const k = await buildKit();
    await k.store.setStrategy("round-robin");
    const winners: string[] = [];
    for (let i = 0; i < 4; i++) {
      for (const id of ["A", "B", "C"]) k.decider(id).answerNext("session", answer);
      const r = await k.list.decideSession(sessionRequest(), context(), rules);
      if (r.ok) winners.push(r.value.entry);
    }
    expect(winners).toEqual(["A", "B", "C", "A"]);
  });

  test("random uses the injected source", async () => {
    const picks = [1, 2];
    const k = await buildKit({ random: () => defined(picks.shift()) });
    await k.store.setStrategy("random");
    for (const id of ["A", "B", "C"]) {
      k.decider(id).answerNext("session", answer);
      k.decider(id).answerNext("session", answer);
    }
    const first = await k.list.decideSession(sessionRequest(), context(), rules);
    const second = await k.list.decideSession(sessionRequest(), context(), rules);
    expect([first.ok && first.value.entry, second.ok && second.value.entry]).toEqual(["B", "C"]);
  });

  test("wrap around after the start and disabled entries are skipped", async () => {
    const k = await buildKit({ random: () => 1 });
    await k.store.setStrategy("random");
    await k.list.setEnabled("B", false);
    k.decider("C").stallNext("session");
    k.decider("A").answerNext("session", answer);
    const r = await k.list.decideSession(sessionRequest(), context(), rules);
    expect(r.ok && [r.value.entry, r.value.failedEntries]).toEqual(["A", ["C"]]);
  });
});
