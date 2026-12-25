import { expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import type { ForgeItemRef, Reference } from "@livespec/references";
import { evidenceResolverOf } from "../../../apps/web/src/lib/server/composition/requests-adapters.ts";

const P = idOf("project", "p1");
const refs: readonly Reference[] = [
  { kind: "change", id: "c-1", version: 1 },
  { kind: "issue", id: "12", version: 1 },
  { kind: "pull-request", id: "30", version: 1 },
];

test("loading asks once for the cited items and returns only the unread ones", async () => {
  const calls: (readonly ForgeItemRef[])[] = [];
  const resolver = evidenceResolverOf(
    { byIds: async () => [] },
    { resolveMany: async () => [] },
    {
      load: async (_projectId, items) => {
        calls.push(items);
        return items.map((item) =>
          item.kind === "issue"
            ? { status: "unread" }
            : {
                status: "known",
                item: {
                  kind: item.kind,
                  number: item.number,
                  title: "Limit",
                  body: "",
                  state: "open",
                  version: 1,
                  readAt: new Date(0),
                },
              },
        );
      },
    },
  );

  const unread = await resolver.load(P, refs);

  expect(calls).toEqual([
    [
      { kind: "issue", number: 12 },
      { kind: "pull-request", number: 30 },
    ],
  ]);
  expect(unread).toEqual([{ kind: "issue", id: "12", version: 1 }]);
});
