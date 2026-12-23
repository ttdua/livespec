import { afterEach, beforeEach, expect, test } from "bun:test";
import type { Request } from "../../src/domain/request.ts";
import { clearDraft } from "../../src/server/draft.ts";
import { P1, must, question, setupRequests, type Harness } from "./test-support.ts";

let h: Harness;
let asked: Request;
beforeEach(async () => {
  h = await setupRequests();
  asked = must(await h.service.open(question()));
});
afterEach(() => h.dispose());

test("the draft key is the request's", async () => {
  await clearDraft(h.deps, asked);
  expect(h.drafts.cleared).toEqual([`request:${asked.id}`]);
});

test("a throwing drafts port is logged by code and never throws", async () => {
  Object.assign(h.drafts, {
    clear: async () => {
      throw new Error("boom secret");
    },
  });
  await clearDraft(h.deps, asked);
  expect(h.logger.logs).toEqual([
    {
      level: "warn",
      msg: "request draft not cleared",
      fields: { requestId: asked.id, projectId: P1, code: "clear-failed" },
    },
  ]);
});
