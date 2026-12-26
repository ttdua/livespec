import { describe, expect, test } from "bun:test";
import { CHANGE, UNIT, loopFinding, loopRound } from "../testing/builders.ts";
import { must, setupLoop, type Loop } from "./test-support.ts";

/** Lets the three retries of a step run. */
async function exhaustRetries(h: Loop) {
  for (let retry = 0; retry < 3; retry++) {
    h.timers.runPending();
    await h.idle();
  }
}

/** Stores a stop as a handler does, without asking for a step. */
async function storeStop(h: Loop) {
  const build = await h.build();
  if (build === undefined || !("counters" in build.state)) throw new Error("no active build");
  await h.repo.putBuild({ ...build, state: { ...build.state, stop: "interrupted" } });
}

const unreadFacts = (h: Loop) => h.logger.logs.filter((l) => l.msg === "fix loop fact not read");

const unreadFact = (code: string) => ({
  level: "warn",
  msg: "fix loop fact not read",
  fields: { changeId: CHANGE, unitId: UNIT, code, error: "Error" },
});

describe("a step that keeps failing", () => {
  test("a stop recorded during the last try wins over internal-error", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    let tries = 0;
    h.units.duringFinish = async () => {
      tries += 1;
      if (tries === 4) await storeStop(h);
      throw new Error("boom");
    };
    await h.finishRound();
    await exhaustRetries(h);
    expect(tries).toBe(4);
    expect(await h.stateOf()).toBe("halted:interrupted@1");
    expect(h.sessions.stateOf(await h.sessionOf())).toBe("closed");
    expect(h.sessions.rested).toEqual([]);
    expect(await h.mainInputs()).toMatchObject([{ class: "notice" }]);
    await h.dispose();
  });

  test("a stored green receipt ends green although the findings cannot be read", async () => {
    const h = await setupLoop();
    h.reviews.add(CHANGE, loopRound({ findings: [loopFinding({ unitId: UNIT })] }));
    must(await h.dispatch());
    h.units.afterFinish = () => h.reviews.faults.fail("ofChange", 100);
    await h.finishRound();
    await exhaustRetries(h);
    expect(await h.stateOf()).toBe("green@1");
    expect(h.units.finished).toHaveLength(1);
    const [message] = await h.mainInputs();
    expect(message?.class).toBe("signal");
    expect(message?.text).toContain("finished green");
    expect(message?.text).toContain("The open findings could not be read.");
    expect(h.logger.logs.map((l) => l.fields?.["code"])).toContain("findings-unread");
    await h.dispose();
  });

  test("a finish whose unit cannot be read halts with internal-error after 4 tries", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    h.units.afterFinish = () => h.units.faults.fail("ofChange", 100);
    await h.finishRound();
    await exhaustRetries(h);
    expect(await h.stateOf()).toBe("halted:internal-error@1");
    expect(h.timers.delays.slice(0, 3)).toEqual([1000, 5000, 30_000]);
    const [message] = await h.mainInputs();
    expect(message?.text).toContain("internal-error");
    expect(unreadFacts(h)).toContainEqual(unreadFact("unit-unread"));
    await h.dispose();
  });

  test("a recorded stop wins although the unit of a finish cannot be read", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    h.units.afterFinish = () => h.units.faults.fail("ofChange", 100);
    await h.finishRound();
    await storeStop(h);
    await exhaustRetries(h);
    expect(await h.stateOf()).toBe("halted:interrupted@1");
    await h.dispose();
  });

  test("a change that cannot be read does not hide a stored green receipt", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    h.units.afterFinish = () => h.changes.faults.fail("get", 100);
    await h.finishRound();
    await exhaustRetries(h);
    expect(await h.stateOf()).toBe("green@1");
    expect(h.units.finished).toHaveLength(1);
    expect(unreadFacts(h)).toContainEqual(unreadFact("change-unread"));
    await h.dispose();
  });

  test("a stop that cannot be read is logged and halts with internal-error", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    let tries = 0;
    h.units.duringFinish = async () => {
      tries += 1;
      if (tries === 4) h.sessions.faults.fail("ofTask");
      throw new Error("boom");
    };
    await h.finishRound();
    await exhaustRetries(h);
    expect(tries).toBe(4);
    expect(await h.stateOf()).toBe("halted:internal-error@1");
    expect(unreadFacts(h)).toEqual([unreadFact("stop-unread")]);
    await h.dispose();
  });
});
