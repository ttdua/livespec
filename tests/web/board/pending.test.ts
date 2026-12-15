import { expect, test } from "bun:test";
import { isStale } from "../../../apps/web/src/lib/features/board/domain/stale.ts";
import { markPending } from "../../../apps/web/src/lib/features/board/domain/pending.ts";
import type { Board } from "../../../apps/web/src/lib/features/board/domain/types.ts";
import { boardRow } from "./support.ts";

const board: Board = {
  version: "1.1",
  changes: [
    {
      key: "build",
      label: "Build",
      folded: false,
      rows: [boardRow("a", { actions: ["pause"] }), boardRow("b", { actions: ["pause"] })],
    },
  ],
  shapings: [
    { key: "queued", label: "Queued", folded: false, rows: [boardRow("a", { kind: "shaping" })] },
  ],
};

test("markPending sets Starting… or Pausing… and clears actions on that row only", () => {
  const paused = markPending(board, "a", "pause");
  const [a, b] = paused.changes[0]?.rows ?? [];
  expect(a?.pending).toBe("Pausing…");
  expect(a?.actions).toEqual([]);
  expect(b?.pending).toBeUndefined();
  expect(b?.actions).toEqual(["pause"]);
  expect(paused.shapings).toEqual(board.shapings);
  expect(markPending(board, "a", "start").changes[0]?.rows[0]?.pending).toBe("Starting…");
  expect(board.changes[0]?.rows[0]?.pending).toBeUndefined();
});

test("isStale: first value compares the version part with boardVersion", () => {
  expect(isStale("3.4", "3.4#0", undefined)).toBe(false);
  expect(isStale("3.4", "3.5#0", undefined)).toBe(true);
});

test("isStale: later, any change of token is stale", () => {
  expect(isStale("3.4", "3.4#1", "3.4#0")).toBe(true);
  expect(isStale("3.4", "3.4#1", "3.4#1")).toBe(false);
});

test("isStale: a tick-0 token of a reconnected stream compares only versions", () => {
  expect(isStale("7.2", "7.2#0", "6.2#3")).toBe(false);
  expect(isStale("7.2", "8.2#0", "7.2#3")).toBe(true);
  expect(isStale("7.2", "7.2#4", "7.2#3")).toBe(true);
});
