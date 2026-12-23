import { afterEach, describe, expect, test } from "bun:test";
import { TASK, findingItem } from "../testing/builders.ts";
import { scoutSurveyItemSource } from "../../src/server/item-source.ts";
import { must, setupScouts, type Harness } from "./test-support.ts";

let h: Harness;
afterEach(() => h.dispose());

describe("scoutSurveyItemSource", () => {
  test("Parent reads the survey by reference", async () => {
    h = await setupScouts();
    await h.openSurvey();
    must(await h.service.recordFindings(TASK, [findingItem(), findingItem({ text: "second" })]));
    must(await h.service.submit(TASK, { summary: "three callers", openPoints: ["why?"] }));
    const event = h.published().at(-1);
    if (event === undefined) throw new Error("no event");
    const ops = await scoutSurveyItemSource.read(h.store.db, event);
    expect(ops).toHaveLength(1);
    const op = ops[0];
    if (op?.op !== "upsert") throw new Error("expected upsert");
    expect(op.item).toMatchObject({
      kind: "session",
      id: "s-9",
      version: 3,
      state: "submitted",
      open: false,
      title: "find the callers of rateLimit",
    });
    for (const part of ["rateLimit has three callers", "second", "three callers", "why?"]) {
      expect(op.item.text).toContain(part);
    }
  });

  test("other events and unknown surveys give no operation", async () => {
    h = await setupScouts();
    await h.openSurvey();
    const event = h.published()[0];
    if (event === undefined) throw new Error("no event");
    await h.store.db.deleteFrom("scout_survey").execute();
    expect(await scoutSurveyItemSource.read(h.store.db, event)).toEqual([]);
    expect(
      await scoutSurveyItemSource.read(h.store.db, { ...event, type: "session.created" } as never),
    ).toEqual([]);
  });
});
