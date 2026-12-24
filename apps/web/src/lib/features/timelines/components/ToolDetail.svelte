<script lang="ts">
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import { useActivityDetail } from "../hooks/use-activity-detail.svelte.ts";

  const MARKERS = {
    same: { marker: " ", spoken: "", tone: "" },
    added: { marker: "+", spoken: "added: ", tone: "bg-primary/10" },
    removed: { marker: "-", spoken: "removed: ", tone: "bg-destructive/10" },
  } as const;

  interface Props {
    id: string;
    sessionId: string;
    seq: number;
  }

  let { id, sessionId, seq }: Props = $props();
  const read = useActivityDetail(
    () => sessionId,
    () => seq,
  );
</script>

<div {id} class="flex flex-col gap-3 rounded-md border p-2">
  {#if read.detail !== undefined}
    {#each read.detail.files as file, i (i)}
      <div role="group" aria-label={file.path} class="flex flex-col gap-1">
        <span class="font-mono text-xs font-medium break-all">{file.path}</span>
        {#if file.cut}<span class="text-xs text-muted-foreground">Cut to fit</span>{/if}
        <div class="rounded-md bg-muted p-2 font-mono text-xs">
          {#each file.lines as line, n (n)}
            <div class={["flex gap-2", MARKERS[line.kind].tone]}>
              <span aria-hidden="true" class="w-2 shrink-0 whitespace-pre"
                >{MARKERS[line.kind].marker}</span
              >
              <span class="sr-only">{MARKERS[line.kind].spoken}</span>
              <span class="min-w-0 break-words whitespace-pre-wrap">{line.text}</span>
            </div>
          {/each}
        </div>
      </div>
    {/each}
    {#if read.detail.omittedDiffs > 0}
      <span class="text-xs text-muted-foreground">Cut to fit</span>
    {/if}
    {#if read.detail.output !== undefined}
      <div role="group" aria-label="Output" class="flex flex-col gap-1">
        <span class="text-xs font-medium">Output</span>
        {#if read.detail.output.cut}
          <span class="text-xs text-muted-foreground">Cut to fit</span>
        {/if}
        <pre class="rounded-md bg-muted p-2 text-xs break-words whitespace-pre-wrap">{read.detail
            .output.text}</pre>
      </div>
    {/if}
  {:else if read.failed}
    <p role="alert" class="text-destructive">Details unavailable</p>
    <div><Button variant="outline" size="sm" onclick={() => void read.retry()}>Retry</Button></div>
  {:else}
    <p class="text-muted-foreground">Loading…</p>
  {/if}
</div>
