import { describe, expect, test } from "bun:test";
import { formatChip } from "@livespec/references";
import {
  gateView,
  type GateSources,
} from "../../../apps/web/src/lib/features/define-gate/domain/gate-view.ts";
import {
  AT,
  draftOf,
  LATER,
  mergedChange,
  request,
  rewrite,
  sources,
  living,
} from "./gate-sources.ts";
import { items, requirement } from "./docs.ts";

const answered: GateSources["request"] = {
  ...request,
  state: {
    stage: "answered",
    answer: { optionId: "approve", notes: "", comments: [], at: LATER, actor: "user" },
  },
};

describe("gate view", () => {
  test("holds the written fields of the document and the versions it was read at", () => {
    const view = gateView(sources, AT);
    expect(view.document).toEqual({ problem: "Bursts", design: "A counter" });
    expect([view.requestId, view.version, view.contentVersion]).toEqual(["request_1", "7", "1|"]);
    expect([view.editedSinceAsked, view.newerThanAnswer]).toEqual([false, false]);
  });

  test("Raw text", () => {
    const { delta } = gateView(sources, AT);
    if (delta.kind !== "shown") throw new Error(delta.kind);
    expect(delta.files.map((file) => file.path)).toEqual(["specs/alpha/spec.md"]);
    const lines = delta.files[0]?.blocks.flatMap((block) => block.lines);
    expect(lines?.filter((part) => part.kind !== "same")).toEqual([
      { kind: "removed", text: "It SHALL cap.\n" },
      { kind: "added", text: "It SHALL cap harder.\n" },
    ]);
  });

  test("the raw text shows the label of a chip and no id", () => {
    const chip = (version: number) =>
      formatChip("Per-IP cap", { kind: "requirement", id: "doc_r9", version });
    const draft = { ...draftOf(), ops: [rewrite(`It SHALL follow ${chip(1)}.`)] };
    const { delta } = gateView({ ...sources, draft }, AT);
    if (delta.kind !== "shown") throw new Error(delta.kind);
    const raw = JSON.stringify(delta.files);
    expect(raw).toContain("It SHALL follow Per-IP cap.");
    expect(raw).not.toContain("doc_r9");

    const cited = items.requirement("r1", requirement("a", "Cap", 1, `See ${chip(1)}.`));
    const moved = { ...draftOf(), ops: [rewrite(`See ${chip(2)}.`)] };
    const bumped = gateView(
      { ...sources, living: [...living.slice(0, 1), cited], draft: moved },
      AT,
    ).delta;
    if (bumped.kind !== "shown") throw new Error(bumped.kind);
    expect(bumped.files.map((file) => file.path)).toEqual(["specs/alpha/spec.md"]);
    expect(JSON.stringify(bumped.files)).not.toContain("doc_r9");
  });

  test("Drafts gone after the merge", () => {
    const view = gateView(
      { ...sources, request: answered, change: mergedChange, draft: undefined },
      AT,
    );
    expect(view.delta).toEqual({ kind: "merged" });
    expect(view.document.problem).toBe("Bursts");
    expect(view.newerThanAnswer).toBe(false);
  });

  test("Delta emptied while the gate waits", () => {
    expect(gateView({ ...sources, draft: undefined }, AT).delta).toEqual({ kind: "empty" });
  });

  test("a delta of operations on items that are gone holds no change", () => {
    const view = gateView({ ...sources, living: [], draft: draftOf() }, AT);
    expect(view.delta).toEqual({ kind: "empty" });
  });

  test("Drafts edited after the answer", () => {
    const newer = { ...draftOf(new Date(3000)), ops: [rewrite("Another.")] };
    const view = gateView({ ...sources, request: answered, draft: newer }, AT);
    expect(view.newerThanAnswer).toBe(true);
    expect(view.editedSinceAsked).toBe(false);
    expect(gateView({ ...sources, request: answered }, AT).newerThanAnswer).toBe(false);
  });

  test("Edited after the question", () => {
    const moved: GateSources["request"] = {
      ...request,
      evidence: [
        {
          reference: { kind: "document", id: "spec-delta:change_c", version: 1 },
          status: "changed",
          currentVersion: 2,
        },
      ],
    };
    expect(gateView({ ...sources, request: moved }, AT).editedSinceAsked).toBe(true);
    const cited: GateSources["request"] = {
      ...request,
      evidence: [{ reference: { kind: "requirement", id: "r1", version: 1 }, status: "changed" }],
    };
    expect(gateView({ ...sources, request: cited }, AT).editedSinceAsked).toBe(false);
  });
});
