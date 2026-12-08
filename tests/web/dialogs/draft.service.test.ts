import { expect, test } from "bun:test";
import { readDraft } from "../../../apps/web/src/lib/features/dialogs/server/draft.service.ts";
import type { DialogDrafts } from "../../../apps/web/src/lib/features/dialogs/server/drafts.repository.ts";

const drafts = (stored: unknown): DialogDrafts => ({
  get: async () => stored,
  save: async () => {},
  clear: async () => {},
});

test("readDraft maps a missing draft to null and keeps values", async () => {
  expect(await readDraft(drafts(undefined), "fx:a")).toBeNull();
  expect(await readDraft(drafts({ n: 1 }), "fx:a")).toEqual({ n: 1 });
  expect(await readDraft(drafts(""), "fx:a")).toBe("");
});
