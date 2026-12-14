<script lang="ts">
  import { getDialogStack } from "#lib/features/dialogs/index.ts";
  import { useSpecs } from "../hooks/use-specs.svelte.ts";
  import CapabilitiesSection from "./CapabilitiesSection.svelte";
  import DecisionsSection from "./DecisionsSection.svelte";
  import GlossarySection from "./GlossarySection.svelte";
  import TextDocsSection from "./TextDocsSection.svelte";

  let { id }: { id: string } = $props();

  const specs = useSpecs(() => id);
  const view = $derived(await specs.loaded());
  const dialogs = getDialogStack();
</script>

<div class="flex flex-col gap-6">
  <CapabilitiesSection
    rows={view.capabilities}
    onOpen={(rowId) => dialogs.open({ kind: "spec-capability", id: rowId })}
  />
  <TextDocsSection
    heading="Product"
    row={view.product}
    onOpen={(rowId) => dialogs.open({ kind: "spec-product", id: rowId })}
  />
  <TextDocsSection
    heading="Constraints"
    row={view.constraints}
    onOpen={(rowId) => dialogs.open({ kind: "spec-constraints", id: rowId })}
  />
  <GlossarySection
    rows={view.glossary}
    onOpen={(rowId) => dialogs.open({ kind: "spec-term", id: rowId })}
  />
  <DecisionsSection
    rows={view.decisions}
    onOpen={(rowId) => dialogs.open({ kind: "spec-decision", id: rowId })}
  />
</div>
