<script lang="ts">
  import { useRowDetail, type ExpandedRow } from "../hooks/use-row-detail.svelte.ts";
  import type { TimelinePanel } from "../hooks/use-timeline-panel.svelte.ts";
  import DetailBlocks from "./DetailBlocks.svelte";

  interface Props {
    id: string;
    panel: TimelinePanel;
    row: ExpandedRow;
    /** The texts may hold reference chips. */
    chips?: boolean;
  }

  let { id, panel, row, chips = false }: Props = $props();
  const { projectId, live } = $derived(panel);
  const read = useRowDetail(
    () => panel.ref,
    () => row,
    () => panel.live.latest(),
  );
</script>

<div {id} class="my-1 ml-5 flex flex-col gap-3 rounded-md border p-3 text-sm">
  {#if read.detail !== undefined}
    <DetailBlocks {projectId} {chips} {live} label="Brief" blocks={read.detail.brief} />
    <DetailBlocks {projectId} {chips} {live} label="Report" blocks={read.detail.report} />
    <DetailBlocks {projectId} {chips} {live} label="Documents" blocks={read.detail.documents} />
  {:else if read.failed}
    <p role="alert" class="text-destructive">Details unavailable</p>
  {:else}
    <p class="text-muted-foreground">Loading…</p>
  {/if}
</div>
