import type { DomainEvent } from "@livespec/contracts";
import { fakeItemSource } from "@livespec/references/testing";
import type { AppDatabase } from "../../../../apps/web/src/lib/server/composition/tokens.ts";

/** Indexes `requirement/<changeId>` at version 1 when a change is created. */
export const requirementSource = fakeItemSource<AppDatabase>("requirements", {
  "change.created": (e: DomainEvent) => [
    {
      op: "upsert",
      item: {
        kind: "requirement",
        id: e.type === "change.created" ? e.payload.changeId : "none",
        version: 1,
        title: "Per-IP cap",
        path: "",
        text: "",
        state: "open",
        open: true,
        updatedAt: new Date(0),
      },
    },
  ],
});
