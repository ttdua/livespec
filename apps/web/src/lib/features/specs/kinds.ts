import type { DialogKind } from "#lib/features/dialogs/index.ts";
import CapabilityMain from "./components/CapabilityMain.svelte";
import DecisionMain from "./components/DecisionMain.svelte";
import RequirementMain from "./components/RequirementMain.svelte";
import TermMain from "./components/TermMain.svelte";
import TextDocMain from "./components/TextDocMain.svelte";

/** The six spec item dialog kinds; `kind` values are the `SpecKind`s. */
export const specKinds: readonly DialogKind[] = [
  {
    kind: "spec-capability",
    groups: [{ id: "Requirements", label: "Requirements" }],
    Main: CapabilityMain,
  },
  {
    kind: "spec-requirement",
    groups: [{ id: "Capability", label: "Capability" }],
    Main: RequirementMain,
  },
  { kind: "spec-product", groups: [], Main: TextDocMain },
  { kind: "spec-constraints", groups: [], Main: TextDocMain },
  { kind: "spec-term", groups: [], Main: TermMain },
  {
    kind: "spec-decision",
    groups: [
      { id: "Supersedes", label: "Supersedes" },
      { id: "Superseded by", label: "Superseded by" },
    ],
    Main: DecisionMain,
  },
];
