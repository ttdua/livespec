<script lang="ts">
  import { RichText } from "#lib/features/references/index.ts";
  import type { DocumentTexts } from "../domain.ts";

  interface Props {
    projectId: string;
    document: DocumentTexts;
  }

  let { projectId, document }: Props = $props();
  const uid = $props.id();
  const sections = [
    ["problem", "Problem"],
    ["scope", "Scope"],
    ["outOfScope", "Out of scope"],
    ["design", "Design"],
  ] as const;
</script>

<section aria-labelledby={uid} class="flex flex-col gap-2 text-sm">
  <h3 id={uid} class="font-medium">Change document</h3>
  {#each sections as [field, heading] (field)}
    {#if document[field] !== undefined}
      <div>
        <h4 class="text-xs text-muted-foreground">{heading}</h4>
        <p class="break-words"><RichText {projectId} text={document[field]} /></p>
      </div>
    {/if}
  {/each}
</section>
