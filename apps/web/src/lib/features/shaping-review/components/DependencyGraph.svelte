<script lang="ts">
  import type { GraphNode } from "../domain/dependency-graph.ts";

  interface Props {
    /** Each level comes after those before it. */
    levels: readonly (readonly GraphNode[])[];
  }

  let { levels }: Props = $props();
  const uid = $props.id();
</script>

{#if levels.length > 0}
  <section aria-labelledby={uid} class="flex flex-col gap-2 text-sm">
    <h3 id={uid} class="font-medium">Dependencies</h3>
    <ol class="flex flex-col gap-2">
      {#each levels as level, depth (depth)}
        <li class="flex flex-wrap gap-2 border-l-2 pl-3" style:margin-left="{depth}rem">
          {#each level as node (node.key)}
            <div class="rounded-lg border px-2 py-1 break-words">
              <span class="font-medium">{node.name}</span>
              {#if node.after.length > 0}
                <span class="text-xs text-muted-foreground">after {node.after.join(", ")}</span>
              {/if}
            </div>
          {/each}
        </li>
      {/each}
    </ol>
  </section>
{/if}
