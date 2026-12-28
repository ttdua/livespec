import { expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import type { RequestRow } from "@livespec/requests";
import {
  waitingAttention,
  waitingRequestsOf,
} from "../../../apps/web/src/lib/features/notifications/server/attention.ts";
import { p, row } from "./support.ts";

test("waitingRequestsOf maps rows with one read; waitingAttention counts", async () => {
  let calls = 0;
  const full = { ...row("a"), kind: "question", blocking: true } as unknown as RequestRow;
  const waiting = waitingRequestsOf({
    listWaiting: async () => {
      calls++;
      return [full];
    },
  });
  expect(await waiting.list(p)).toEqual([{ id: idOf("request", "a") }]);
  expect(calls).toBe(1);
  expect(await waitingAttention(waiting).waitingCount(p)).toBe(1);
});
