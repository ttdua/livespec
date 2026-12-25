import { expect, test } from "bun:test";
import type { DeciderEntry } from "@livespec/decider-system-one";
import {
  closed,
  EMPTY_PANEL,
  opened,
  rowAnswered,
  saveAnswered,
} from "../../../apps/web/src/lib/features/settings/domain/decider-panel.ts";

const GONE = "This decider no longer exists.";

const entry: DeciderEntry = {
  id: "jev",
  url: "https://a.example/v1",
  model: "m",
  keyEnv: "K",
  timeoutMs: 10,
  enabled: true,
  position: 0,
};

const keyOf = (panel: typeof EMPTY_PANEL): string => panel.editing?.key ?? "";

test("opening holds a copy of the entry as it was shown", () => {
  const shown = { ...entry };
  const panel = opened(EMPTY_PANEL, shown);
  shown.model = "changed";
  expect(panel.editing?.entry).toEqual(entry);
});

test("each opening of an entry gets a new form key", () => {
  const first = opened(EMPTY_PANEL, entry);
  const again = opened(closed(first), entry);
  expect(again.editing).toBeDefined();
  expect(keyOf(again)).not.toBe(keyOf(first));
});

test("a successful save closes its form", () => {
  const panel = opened(EMPTY_PANEL, entry);
  expect(saveAnswered(panel, keyOf(panel), undefined).editing).toBeUndefined();
});

test("a save of a removed entry keeps the form open", () => {
  const panel = opened(EMPTY_PANEL, entry);
  expect(saveAnswered(panel, keyOf(panel), GONE)).toEqual(panel);
});

test("a late answer of an earlier form leaves the open one", () => {
  const first = opened(EMPTY_PANEL, entry);
  const second = opened(first, { ...entry, id: "other" });
  expect(saveAnswered(second, keyOf(first), undefined).editing).toEqual(second.editing);
});

test("a row action on a removed entry is named until an action succeeds", () => {
  const refused = rowAnswered(EMPTY_PANEL, "jev", GONE);
  expect(refused.notice).toBe(`jev: ${GONE}`);
  expect(rowAnswered(refused, "b", undefined).notice).toBeUndefined();
  expect(saveAnswered(refused, "new", undefined).notice).toBeUndefined();
});

test("a row action leaves the open form", () => {
  const panel = opened(EMPTY_PANEL, entry);
  expect(rowAnswered(panel, "jev", GONE).editing).toBe(panel.editing);
});
