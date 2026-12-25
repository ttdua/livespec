import { describe, expect, test } from "bun:test";
import { EVENT_TYPES } from "@livespec/contracts";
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

  test("the dialog wakes on requests, Shapings, documents, units, reviews and forge items", () => {
    expect(REQUEST_DIALOG_EVENTS).toEqual(
      EVENT_TYPES.filter(
        (t) =>
          t.startsWith("request.") ||
          t.startsWith("shaping.") ||
          [
            "doc.version-created",
            "units.changed",
            "reviews.changed",
            "forge-item.changed",
          ].includes(t),
      ),
    );
    expect(REQUEST_DIALOG_EVENTS).toContain("request.message-posted");
    expect(REQUEST_DIALOG_EVENTS.filter((t) => t.startsWith("change."))).toEqual([]);
  });
});
