import { describe, expect, test } from "bun:test";
import {
  dialogActions,
  registerDialogActions,
  visibleActions,
  type DialogAction,
} from "../../../apps/web/src/lib/features/dialogs/actions.ts";

const chat: DialogAction = { id: "chat", label: "Chat", needsProject: true, run: () => {} };
const help: DialogAction = { id: "help", label: "Help", needsProject: false, run: () => {} };

describe("dialog actions", () => {
  test("Chat action in a dialog header: needsProject actions need a project", () => {
    expect(visibleActions([chat, help], "p1")).toEqual([chat, help]);
    expect(visibleActions([chat, help], undefined)).toEqual([help]);
  });

  test("registering the same object again is a no-op", () => {
    registerDialogActions([chat]);
    expect(() => registerDialogActions([chat])).not.toThrow();
    expect(dialogActions()).toEqual([chat]);
  });

  test("another object under a taken id throws", () => {
    expect(() => registerDialogActions([{ ...chat }])).toThrow();
  });
});
