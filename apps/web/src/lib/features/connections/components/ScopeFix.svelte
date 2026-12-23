<script lang="ts">
  import type { ScopeFix } from "@livespec/forge";

  let { fix }: { fix: ScopeFix } = $props();
</script>

<div class="flex flex-col gap-1 text-sm">
  {#if fix.kind === "command"}
    <span>Run this command:</span>
    <code class="rounded bg-muted px-2 py-1 font-mono select-all">{fix.command}</code>
  {:else}
    <span>
      Create a new token at
      <a class="underline" href={fix.settingsUrl} rel="noreferrer" target="_blank"
        >{fix.settingsUrl}</a
      >
      with the scopes:
    </span>
    <span class="font-mono">{fix.scopes.join(", ")}</span>
    <span>Then update the tea login:</span>
    {#each fix.commands as command (command)}
      <code class="rounded bg-muted px-2 py-1 font-mono select-all">{command}</code>
    {/each}
  {/if}
</div>
