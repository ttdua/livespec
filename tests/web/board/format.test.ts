import { expect, test } from "bun:test";
import { formatSince } from "../../../apps/web/src/lib/features/board/domain/format.ts";

const now = Date.UTC(2026, 0, 1, 12);
const ago = (ms: number) => new Date(now - ms).toISOString();
const S = 1000;
const M = 60 * S;
const H = 60 * M;

test("formatSince rounds down across the boundaries", () => {
  expect(formatSince(ago(59 * S), now)).toBe("just now");
  expect(formatSince(ago(M), now)).toBe("1m");
  expect(formatSince(ago(59 * M + 59 * S), now)).toBe("59m");
  expect(formatSince(ago(60 * M), now)).toBe("1h");
  expect(formatSince(ago(23 * H + 59 * M), now)).toBe("23h");
  expect(formatSince(ago(24 * H), now)).toBe("1d");
  expect(formatSince(ago(50 * H), now)).toBe("2d");
});

test("a future update reads as just now", () => {
  expect(formatSince(ago(-5 * M), now)).toBe("just now");
});
