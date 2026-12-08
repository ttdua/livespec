import { describe, expect, test } from "bun:test";
import { ManualClock } from "@livespec/contracts/fakes";
import { createTestStore } from "@livespec/store/testing";
import { createDialogDrafts } from "../../../apps/web/src/lib/features/dialogs/server/drafts.repository.ts";
import {
  dialogsMigrations,
  type DialogDraftsTables,
} from "../../../apps/web/src/lib/features/dialogs/server/drafts.store.ts";

describe("dialog drafts repository", () => {
  test("save, get, overwrite and clear", async () => {
    await using ts = await createTestStore<DialogDraftsTables & never>({
      modules: [dialogsMigrations],
    });
    const drafts = createDialogDrafts(ts.db as never, new ManualClock(new Date(5)));
    expect(await drafts.get("fixture:a")).toBeUndefined();
    await drafts.save("fixture:a", { notes: "x" });
    expect(await drafts.get("fixture:a")).toEqual({ notes: "x" });
    await drafts.save("fixture:a", { notes: "y" });
    expect(await drafts.get("fixture:a")).toEqual({ notes: "y" });
    await drafts.clear("fixture:a");
    expect(await drafts.get("fixture:a")).toBeUndefined();
  });
});
