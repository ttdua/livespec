import { describe, expect, test } from "bun:test";
import type { SessionUpdate } from "@livespec/contracts";
import { ToolTitles, UpdateHub } from "../../src/acp/updates.ts";

const warning = (i: number): SessionUpdate => ({ kind: "warning", message: String(i) });

describe("UpdateHub", () => {
  test("updates emitted before the first subscriber are kept up to a bound", () => {
    const hub = new UpdateHub();
    for (let i = 0; i < 150; i++) hub.emit(warning(i));
    const got: SessionUpdate[] = [];
    hub.subscribe((u) => got.push(u));
    expect(got).toHaveLength(100);
    expect(got[0]).toEqual(warning(50));
  });

  test("a later subscriber gets only live updates", () => {
    const hub = new UpdateHub();
    hub.emit(warning(1));
    const first: SessionUpdate[] = [];
    hub.subscribe((u) => first.push(u));
    const second: SessionUpdate[] = [];
    hub.subscribe((u) => second.push(u));
    hub.emit(warning(2));
    expect(first).toEqual([warning(1), warning(2)]);
    expect(second).toEqual([warning(2)]);
  });

  test("a muted hub emits nothing", () => {
    const hub = new UpdateHub();
    const got: SessionUpdate[] = [];
    hub.subscribe((u) => got.push(u));
    hub.mute();
    hub.emit(warning(1));
    expect(got).toEqual([]);
  });
});

describe("ToolTitles", () => {
  test("a warning passes through", () => {
    expect(new ToolTitles().map({ kind: "warning", message: "m" })).toEqual({
      kind: "warning",
      message: "m",
    });
  });
});
