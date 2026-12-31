import { describe, expect, test } from "bun:test";
import {
  createNamePreview,
  namesIn,
  previewKey,
  type NameAnswer,
} from "../../../apps/web/src/lib/features/shaping-review/domain/name-preview.ts";
import { seededNames } from "../../../apps/web/src/lib/features/shaping-review/domain/proposal-edits.ts";
import { brief, own } from "./briefs.ts";

type Read = Readonly<{
  wanted: string;
  answer: (names: readonly string[] | null) => void;
  fail: () => void;
}>;

/** A preview over reads that are answered by hand and timers that fire on demand. */
function preview() {
  const reads: Read[] = [];
  const timers: { ms: number; run: () => void; cancelled: boolean }[] = [];
  let shown: NameAnswer | undefined;
  const unit = createNamePreview<string>({
    read: (wanted) =>
      new Promise((resolve, reject) => {
        reads.push({ wanted, answer: resolve, fail: () => reject(new Error("offline")) });
      }),
    after: (ms, run) => {
      const timer = { ms, run, cancelled: false };
      timers.push(timer);
      return () => {
        timer.cancelled = true;
      };
    },
    answered: (answer) => {
      shown = answer;
    },
  });
  const fire = () => {
    for (const timer of timers.splice(0)) if (!timer.cancelled) timer.run();
  };
  return { unit, reads, timers, fire, shown: () => shown };
}

const settled = () => new Promise<void>((done) => setImmediate(done));

describe("name preview", () => {
  test("names are read a moment after they are wanted", () => {
    const p = preview();
    p.unit.want("a", "first", false);
    expect(p.reads).toEqual([]);
    expect(p.timers.map((t) => t.ms)).toEqual([250]);
    p.fire();
    expect(p.reads.map((r) => r.wanted)).toEqual(["first"]);
  });

  test("known names are not read", () => {
    const p = preview();
    p.unit.want("a", "first", true);
    expect(p.timers).toEqual([]);
  });

  test("a superseded key cancels its timer", () => {
    const p = preview();
    p.unit.want("a", "first", false);
    p.unit.want("b", "second", false);
    expect(p.timers.map((t) => t.cancelled)).toEqual([true, false]);
    p.fire();
    expect(p.reads.map((r) => r.wanted)).toEqual(["second"]);
  });

  test("a late first answer does not overwrite the second", async () => {
    const p = preview();
    p.unit.want("a", "first", false);
    p.fire();
    p.unit.want("b", "second", false);
    p.fire();
    p.reads[1]?.answer(["second"]);
    await settled();
    p.reads[0]?.answer(["first"]);
    await settled();
    expect(p.shown()).toEqual({ key: "b", names: ["second"] });
  });

  test("a dropped read answers nothing", async () => {
    const p = preview();
    p.unit.want("a", "first", false);
    p.fire();
    p.unit.drop();
    p.reads[0]?.answer(["first"]);
    await settled();
    expect(p.shown()).toBeUndefined();
  });

  test("a failed read is tried again at once", async () => {
    const p = preview();
    p.unit.want("a", "first", false);
    p.fire();
    p.reads[0]?.fail();
    await settled();
    expect(p.shown()).toEqual({ key: "a", names: null });

    p.unit.retry("a", "first");
    expect(p.shown()).toBeUndefined();
    p.reads[1]?.answer(["a-2"]);
    await settled();
    expect(p.shown()).toEqual({ key: "a", names: ["a-2"] });
  });

  test("a new refusal count reads again", async () => {
    const p = preview();
    const content = { contentVersion: "1", seed: ["rate-limit", "per-ip-cap"], edits: own };
    const want = (refusals: number) => {
      const key = previewKey(content, refusals);
      const seeded = seededNames({ brief, ...content, refusals });
      p.unit.want(key, "w", namesIn(p.shown(), key, seeded) !== undefined);
      p.fire();
      return key;
    };
    want(0);
    expect(p.reads).toEqual([]);
    const key = want(1);
    expect(p.reads).toHaveLength(1);
    p.reads[0]?.answer(["rate-limit-2", "per-ip-cap"]);
    await settled();
    expect(namesIn(p.shown(), key, undefined)).toEqual(["rate-limit-2", "per-ip-cap"]);
  });

  test("a preview is dropped when the content or its seed changes", () => {
    const content = { contentVersion: "1", seed: ["a"], edits: own };
    const answer = { key: previewKey(content, 0), names: ["old"] };
    for (const next of [
      { ...content, contentVersion: "2" },
      { ...content, seed: ["a-2"] },
    ]) {
      expect(namesIn(answer, previewKey(next, 0), undefined)).toBeUndefined();
    }
  });
});
