import { describe, expect, test } from "bun:test";
import {
  dialogActions,
  registerDialogActions,
  visibleActions,
  type DialogAction,
} from "../../../apps/web/src/lib/features/dialogs/actions.ts";

const action = (id: string, needsProject: boolean): DialogAction => ({
  id,
  label: id,
  needsProject,
  run: () => {},
});

describe("dialog actions", () => {
  test("Chat action in a dialog header: needsProject actions need a project", () => {
    const chat = action("chat", true);
    const help = action("help", false);
    expect(visibleActions([chat, help], "p1")).toEqual([chat, help]);
    expect(visibleActions([chat, help], undefined)).toEqual([help]);
  });

  test("registering the same object again is a no-op", () => {
    const own = action("same-object", false);
    registerDialogActions([own]);
    expect(() => registerDialogActions([own])).not.toThrow();
    expect(dialogActions().filter((a) => a.id === own.id)).toEqual([own]);
  });

  test("another object under a taken id replaces it (HMR)", () => {
    const own = action("taken-id", false);
    const replacement = { ...own };
    registerDialogActions([own]);
    expect(() => registerDialogActions([replacement])).not.toThrow();
    const found = dialogActions().filter((a) => a.id === own.id);
    expect(found).toHaveLength(1);
    expect(found[0]).toBe(replacement);
  });
});
