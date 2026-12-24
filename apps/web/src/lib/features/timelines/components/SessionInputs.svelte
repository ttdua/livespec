<script lang="ts">
  import type { SessionInputs } from "../hooks/use-session-inputs.svelte.ts";
  import InputItem from "./InputItem.svelte";

  interface Props {
    projectId: string;
    read: SessionInputs;
  }

  let { projectId, read }: Props = $props();
  const uid = $props.id();
</script>

<section
  aria-labelledby={uid}
  class="max-h-1/3 shrink-0 overflow-y-auto border-t px-4 py-3 text-sm"
>
  <h3 id={uid} class="font-medium">Inputs</h3>
  {#if read.inputs !== undefined}
    {#if read.inputs.length === 0}
      <p class="text-muted-foreground">None</p>
    {:else}
      <ol aria-labelledby={uid} class="divide-y">
        {#each read.inputs as input (input.id)}
          <InputItem {projectId} {input} />
        {/each}
      </ol>
    {/if}
  {:else if read.failed}
    <p role="alert" class="text-destructive">Inputs unavailable</p>
  {:else}
    <p class="text-muted-foreground">Loading…</p>
  {/if}
</section>
