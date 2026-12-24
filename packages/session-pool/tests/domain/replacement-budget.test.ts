import { describe, expect, test } from "bun:test";
import { planReplacement, type PastSession } from "../../src/domain/replacement-budget.ts";

const NOW = new Date("2026-12-15T10:00:00Z");
const HOUR = 3_600_000;
const HALF_HOUR = 1_800_000;
const DAY = 86_400_000;

const ago = (ms: number): Date => new Date(NOW.getTime() - ms);

const s = (generation: number, createdAgoMs: number, endedAgoMs: number | null): PastSession => ({
  generation,
  createdAt: ago(createdAgoMs),
  endedAt: endedAgoMs === null ? null : ago(endedAgoMs),
});

/** Sessions created at `createdAgo`, oldest first, generations from 2; the newest ended just now. */
const replacements = (createdAgo: readonly number[]): PastSession[] =>
  createdAgo.map((ms, i) => s(i + 2, ms, i === createdAgo.length - 1 ? 0 : ms));

const recent = (count: number): PastSession[] =>
  replacements(Array.from({ length: count }, (_, i) => (count - i) * 1000));

/** `count` creation ages one hour apart, oldest first, the newest one hour old. */
const hourly = (count: number): number[] =>
  Array.from({ length: count }, (_, i) => (count - i) * HOUR);

const plan = (past: readonly PastSession[]) => planReplacement(past, NOW);

const wait = (ms: number) => ({ kind: "wait" as const, ms });
const spent = (count: number, windowMs: number) => ({ kind: "spent" as const, count, windowMs });

describe("planReplacement", () => {
  test("no session opens", () => {
    expect(plan([])).toEqual({ kind: "open" });
  });

  test("first replacement waits 10 seconds", () => {
    expect(plan([s(1, 1000, 0)])).toEqual(wait(10_000));
  });

  test("time already passed shortens the wait", () => {
    expect(plan([s(1, 5000, 4000)])).toEqual(wait(6000));
  });

  test("an elapsed delay opens", () => {
    expect(plan([s(1, 20_000, 10_000)])).toEqual({ kind: "open" });
  });

  test.each([
    [1, 30_000],
    [2, 90_000],
    [4, 90_000],
  ])("%i replacements in the window wait %i ms", (count, ms) => {
    expect(plan(recent(count))).toEqual(wait(ms));
  });

  test("five in the window are spent", () => {
    expect(plan(recent(5))).toEqual(spent(5, HALF_HOUR));
  });

  test("six in the window report their count", () => {
    expect(plan(recent(6))).toEqual(spent(6, HALF_HOUR));
  });

  test("a replacement exactly 30 minutes old does not count", () => {
    expect(plan(replacements([HALF_HOUR, 4000, 3000, 2000, 1000]))).toEqual(wait(90_000));
  });

  test("a replacement one ms younger counts", () => {
    expect(plan(replacements([HALF_HOUR - 1, 4000, 3000, 2000, 1000]))).toEqual(
      spent(5, HALF_HOUR),
    );
  });

  test("twenty in a day are spent", () => {
    expect(plan(replacements(hourly(20)))).toEqual(spent(20, DAY));
  });

  test("nineteen in a day are not", () => {
    expect(plan(replacements(hourly(19)))).toEqual(wait(10_000));
  });

  test("a replacement exactly 24 hours old does not count", () => {
    expect(plan(replacements([DAY, ...hourly(19)]))).toEqual(wait(10_000));
  });

  test("both limits reached report the shorter window", () => {
    const older = hourly(16).slice(0, 15);
    expect(plan(replacements([...older, 5000, 4000, 3000, 2000, 1000]))).toEqual(
      spent(5, HALF_HOUR),
    );
  });

  test("generation 1 does not count", () => {
    expect(plan([s(1, 9000, 8000), ...recent(4)])).toEqual(wait(90_000));
  });

  test("a missing end counts from the creation", () => {
    expect(plan([s(1, 3000, null)])).toEqual(wait(7000));
  });

  test("a clock set back keeps the delay", () => {
    expect(plan([s(1, 1000, -60_000)])).toEqual(wait(10_000));
  });
});
