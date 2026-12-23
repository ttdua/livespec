import { describe, expect, test } from "bun:test";
import { shownSubject } from "../../../apps/web/src/lib/features/timelines/domain.ts";

const loading = { ready: false, error: undefined };
const arrived = { ready: true, error: undefined };
const failed = { ready: false, error: new Error("unavailable") };

describe("shownSubject", () => {
  test("holds a subject back until every first read has arrived", () => {
    expect(shownSubject(undefined, "change:a", [arrived, loading])).toBeUndefined();
    expect(shownSubject(undefined, "change:a", [arrived, arrived])).toBe("change:a");
  });

  test("a failed read settles as an arrived one does", () => {
    expect(shownSubject(undefined, "shaping:a", [arrived, failed])).toBe("shaping:a");
  });

  test("a shown subject stays shown while it is read again", () => {
    expect(shownSubject("shaping:a", "shaping:a", [loading, loading])).toBe("shaping:a");
  });

  test("another subject waits for its own reads", () => {
    expect(shownSubject("change:a", "change:b", [loading])).not.toBe("change:b");
  });

  test("a subject without reads is shown at once", () => {
    expect(shownSubject(undefined, "session:a", [])).toBe("session:a");
  });
});
