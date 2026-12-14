<script lang="ts">
  import type { ServerCheck } from "@livespec/mcp-library";
  import { formatTime } from "../domain/format.ts";

  interface Props {
    check: ServerCheck | null;
  }

  let { check }: Props = $props();
</script>

{#if check === null}
  <p class="text-muted-foreground text-xs">Not checked yet.</p>
{:else}
  <div class="flex flex-col gap-1 text-xs" aria-label="Last check">
    <p>
      <strong>{check.outcome}</strong> · {formatTime(check.checkedAt)}
      {#if check.outcome !== "ok"}· {check.message}{/if}
    </p>
    {#if check.variables.length > 0}
      <ul>
        {#each check.variables as variable (variable.name)}
          <li>{variable.name}: {variable.resolution}</li>
        {/each}
      </ul>
    {/if}
    {#if check.outcome === "ok" && check.tools.length > 0}
      <ul>
        {#each check.tools as tool (tool.name)}
          <li><code>{tool.name}</code> {tool.description}</li>
        {/each}
      </ul>
    {/if}
  </div>
{/if}
