import { describe, expect, test } from "bun:test";
import { buildOf, reviewOf } from "../testing/builders.ts";
import { dispatchReviewer, inReview, remindersOf } from "./review-support.ts";
import { must, setupLoop, type Loop } from "./test-support.ts";

const resumeCodes = (h: Loop) =>
  h.logger.logs.filter((l) => l.msg === "fix loop resume failed").map((l) => l.fields?.["code"]);

describe("Continuing after a restart with one unreadable table", () => {
  test("the reviews are requested although the unsettled builds cannot be read", async () => {
    const h = await inReview();
    const { sessionId } = must(await dispatchReviewer(h));
    await h.stop();
    h.sessions.endTurn(sessionId);
    await h.repo.putBuild(buildOf());
    await h.store.db.updateTable("fixloop_build").set({ state: "{}" }).execute();
    await h.boot();
    expect(remindersOf(h, sessionId)).toHaveLength(1);
    expect(resumeCodes(h)).toContain("build-requests-failed");
    expect(resumeCodes(h)).not.toContain("review-requests-failed");
    await h.dispose();
  });

  test("the builds are requested although the active reviews cannot be read", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    const session = await h.sessionOf();
    await h.stop();
    h.sessions.endTurn(session);
    await h.repo.putReview(reviewOf());
    await h.store.db.updateTable("fixloop_review").set({ work: "{}" }).execute();
    await h.boot();
    expect(h.sessions.inputsOf(session).filter((i) => i.key.includes("remind"))).toHaveLength(1);
    expect(resumeCodes(h)).toContain("review-requests-failed");
    expect(resumeCodes(h)).not.toContain("build-requests-failed");
    await h.dispose();
  });
});
