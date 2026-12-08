import { describe, expect, test } from "bun:test";
import type { DialogKind } from "../../../apps/web/src/lib/features/dialogs/dialog-kind.ts";
import {
  dialogKind,
  registerDialogKinds,
} from "../../../apps/web/src/lib/features/dialogs/kinds.ts";

// The panel component is irrelevant to the registry; a stub avoids loading Svelte.
const fixture = { kind: "fixture", groups: [], Main: (() => {}) as never } satisfies DialogKind;

describe("dialog kinds", () => {
  test("a registered kind is found", () => {
    registerDialogKinds([fixture]);
    expect(dialogKind("fixture")).toBe(fixture);
  });

  test("registering the same kind object again is a no-op", () => {
    // The layout module re-evaluates on HMR and registers the same objects again.
    expect(() => registerDialogKinds([fixture])).not.toThrow();
    expect(dialogKind("fixture")).toBe(fixture);
  });

  test("registering another object under a taken kind throws", () => {
    expect(() => registerDialogKinds([{ ...fixture }])).toThrow();
  });

  test("an unknown kind is undefined", () => {
    expect(dialogKind("nope")).toBeUndefined();
  });
});
