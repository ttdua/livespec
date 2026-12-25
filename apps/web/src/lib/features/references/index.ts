export { default as ReferenceChip } from "./components/ReferenceChip.svelte";
export { default as RichText } from "./components/RichText.svelte";
export { default as ShapingLabel } from "./components/ShapingLabel.svelte";
// Client-safe re-export for features that refresh resolved chips.
export { resolveForgeItem, resolveRef } from "./remote/references.remote.ts";
export { useReferenceChip } from "./hooks/use-reference-chip.svelte.ts";
export { default as LiveChip } from "./components/LiveChip.svelte";
export { useChipRefresh } from "./hooks/use-chip-refresh.svelte.ts";
