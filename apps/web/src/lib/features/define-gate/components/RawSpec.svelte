<script lang="ts">
  import { TextDiff } from "#lib/features/references/index.ts";
  import type { RawSpecFile } from "../domain.ts";

  interface Props {
    files: readonly RawSpecFile[];
  }

  let { files }: Props = $props();
</script>

{#each files as file (file.path)}
  <div class="flex flex-col gap-1">
    <h4 class="font-mono text-xs break-all">{file.path}</h4>
    <div class="rounded-lg bg-muted p-2 font-mono text-xs">
      {#each file.blocks as block, i (i)}
        <div>
          <TextDiff diff={block.lines} />
          {#if block.referenceChanged}
            <span class="text-muted-foreground italic">reference changed</span>
          {/if}
        </div>
      {/each}
    </div>
  </div>
{/each}
