import { describe, expect, test } from "bun:test";
import { idOf } from "../../../src/kernel/ids.ts";
import { describeUsageContract, type UsageSubject } from "../../testing/usage.ts";
import { InMemoryUsage } from "./fake.ts";
import type { UsageRecord } from "../../../src/ports/usage/port.ts";

function subject(): UsageSubject {
  return { usage: new InMemoryUsage() };
}

describeUsageContract("InMemoryUsage", subject);

const PROJECT = idOf("project", "proj-a");

function record(overrides: Partial<UsageRecord> = {}): UsageRecord {
  return {
    id: idOf("usage-record", "u1"),
    at: new Date(Date.UTC(2026, 0, 1)),
    projectId: PROJECT,
    role: "implementer",
    modelId: "model-x",
    tokens: { input: 10, output: 5, cacheRead: 0, cacheWrite: 0 },
    durationMs: 100,
    ...overrides,
  };
}

describe("InMemoryUsage", () => {
  test("a listed record is a copy: mutating it does not change the next list", async () => {
    const usage = new InMemoryUsage();
    await usage.record(record());
    const [first] = await usage.list({});
    if (first === undefined) throw new Error("expected one record");
    Object.assign(first.tokens, { input: 999 });
    Object.assign(first, { modelId: "changed" });
    const [again] = await usage.list({});
    expect(again?.tokens.input).toBe(10);
    expect(again?.modelId).toBe("model-x");
  });

  test("a stored record is a copy: mutating the input after recording does not change the store", async () => {
    const usage = new InMemoryUsage();
    const input = record();
    await usage.record(input);
    Object.assign(input.tokens, { input: 999 });
    const [stored] = await usage.list({});
    expect(stored?.tokens.input).toBe(10);
  });

  test("the same record with keys in another order records without conflict", async () => {
    const usage = new InMemoryUsage();
    await usage.record(record());
    const reordered = {
      durationMs: 100,
      tokens: { cacheWrite: 0, cacheRead: 0, output: 5, input: 10 },
      modelId: "model-x",
      role: "implementer",
      projectId: PROJECT,
      at: new Date(Date.UTC(2026, 0, 1)),
      id: idOf("usage-record", "u1"),
    } satisfies UsageRecord;
    expect((await usage.record(reordered)).ok).toBe(true);
    expect(await usage.list({})).toHaveLength(1);
  });

  test("optional fields present on one side only is a conflict", async () => {
    const usage = new InMemoryUsage();
    await usage.record(record());
    const result = await usage.record(record({ deciderEntry: "entry-1" }));
    expect(result.ok).toBe(false);
  });

  test("same calls give same results", async () => {
    const run = async () => {
      const usage = new InMemoryUsage();
      await usage.record(
        record({ id: idOf("usage-record", "b"), at: new Date(Date.UTC(2026, 0, 2)) }),
      );
      await usage.record(record({ id: idOf("usage-record", "a") }));
      const conflict = await usage.record(record({ id: idOf("usage-record", "a"), durationMs: 1 }));
      return {
        listed: await usage.list({}),
        conflictCode: conflict.ok ? null : conflict.error.code,
        deleted: await usage.deleteBefore(new Date(Date.UTC(2026, 0, 2))),
        remaining: await usage.list({}),
      };
    };
    expect(await run()).toEqual(await run());
  });
});
