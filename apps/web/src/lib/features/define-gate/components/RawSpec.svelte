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
    <pre class="rounded-lg bg-muted p-2 text-xs whitespace-pre-wrap"><TextDiff
        diff={file.lines}
      /></pre>
  </div>
{/each}
