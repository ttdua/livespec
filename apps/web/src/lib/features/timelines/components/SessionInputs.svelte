<script lang="ts">
  import type { LiveItem } from "../hooks/use-live-refresh.svelte.ts";
  import { useSessionInputs } from "../hooks/use-session-inputs.svelte.ts";
  import InputItem from "./InputItem.svelte";

  interface Props {
    projectId: string;
    sessionId: string;
    live: LiveItem;
  }

  let { projectId, sessionId, live }: Props = $props();
  const uid = $props.id();
  const read = useSessionInputs(() => sessionId, {
    version: () => live.version(),
    latest: () => live.latest(),
  });
</script>

<section aria-labelledby={uid} class="max-h-1/3 shrink-0 overflow-y-auto border-t px-4 py-3 text-sm">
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
