import { describe, expect, test } from "bun:test";
import type { RequestView } from "@livespec/requests";
import { itemVersion, panelVersion } from "../../../apps/web/src/lib/features/dialogs/domain.ts";
import {
  REQUEST_DIALOG_EVENTS,
  requestDialogView,
  requestVersion,
} from "../../../apps/web/src/lib/features/requests/domain.ts";
import { at, requestView } from "./support.ts";

const digest = (s: string) => Bun.hash(s).toString(16);
const versionOf = (over: Partial<RequestView> = {}) => requestVersion(requestView(over), digest);

const answered = {
  stage: "answered",
  answer: { optionId: "real-ip", notes: "", comments: [], at, actor: "user" },
} as const;

describe("request version", () => {
  test("Closed request ignores its evidence", () => {
    const changed = "1|requirement/req-limit@3";
    for (const state of [answered, { stage: "open", awaitingRevision: true } as const]) {
      expect(versionOf({ state, contentVersion: changed })).toBe(versionOf({ state }));
    }
    expect(versionOf({ contentVersion: changed })).not.toBe(versionOf());
  });

  test("findings do not change the version of an answered or awaiting request", () => {
    const findings = [{ id: "f-1", title: "t", severity: "major", open: true }];
    for (const state of [answered, { stage: "open", awaitingRevision: true } as const]) {
      const gate = { kind: "define-gate", state } as const;
      expect(versionOf({ ...gate, findings })).toBe(versionOf({ ...gate, findings: [] }));
    }
  });

  test("a change of the request itself changes every version", () => {
    expect(versionOf({ version: 2 })).not.toBe(versionOf());
    expect(versionOf({ state: answered, version: 2 })).not.toBe(versionOf({ state: answered }));
  });

  test("New finding of a gate", () => {
    const finding = { id: "f-1", title: "t", severity: "major", open: true };
    const none = versionOf({ kind: "define-gate", findings: [] });
    const open = versionOf({ kind: "define-gate", findings: [finding] });
    const disposed = versionOf({
      kind: "define-gate",
      findings: [{ ...finding, disposition: "fixed", open: false }],
    });

    expect(open).not.toBe(none);
    expect(disposed).not.toBe(open);
  });

  test("a message changes only the panel part", () => {
    const thread = [{ seq: 1, author: "agent", text: "hi", at }] as const;

    expect(itemVersion(versionOf({ thread }))).toBe(itemVersion(versionOf()));
    expect(panelVersion(versionOf())).toBe("0");
    expect(panelVersion(versionOf({ thread }))).toBe("1");
  });

  test("the view holds the item part", () => {
    expect(requestDialogView(requestView(), digest).version).toBe(itemVersion(versionOf()));
  });

  test("the dialog wakes on requests, Shapings, documents, drafts, units, reviews and forge items", () => {
    expect(REQUEST_DIALOG_EVENTS).toEqual([
      "shaping.opened",
      "shaping.approved",
      "shaping.activated",
      "shaping.declined",
      "shaping.step-recorded",
      "change.step-recorded",
      "request.opened",
      "request.answered",
      "request.revised",
      "request.changes-requested",
      "request.withdrawn",
      "doc.version-created",
      "doc.delta-changed",
      "units.changed",
      "reviews.changed",
      "forge-item.changed",
      "request.message-posted",
    ]);
  });
});
