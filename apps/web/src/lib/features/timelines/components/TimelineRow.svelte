<script lang="ts">
  import { RichText } from "#lib/features/references/index.ts";
  import { Badge } from "#lib/shared/components/ui/badge/index.ts";
  import { formatSince } from "#lib/shared/domain/since.ts";
  import { mayHoldChips, outcomeLabel, type TimelineRow } from "../domain.ts";
  import type { TimelinePanel } from "../hooks/use-timeline-panel.svelte.ts";
  import ReferenceItem from "./ReferenceItem.svelte";
  import RowButton from "./RowButton.svelte";
  import RowDetail from "./RowDetail.svelte";
  import SessionButton from "./SessionButton.svelte";
  import Self from "./TimelineRow.svelte";
  import UnitLine from "./UnitLine.svelte";

  interface Props {
    panel: TimelinePanel;
    row: TimelineRow;
  }

  let { panel, row }: Props = $props();
  const uid = $props.id();
  const expanded = $derived(panel.isExpanded(row.key));
  const outcome = $derived(outcomeLabel(row));
  const chips = $derived(mayHoldChips(row));
</script>

<li class="py-0.5">
  <div class="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
    <RowButton
      id="{uid}-row"
      title={row.title}
      outcome={row.outcome}
      {expanded}
      controls="{uid}-detail"
      onToggle={() => panel.toggle(row.key)}
    />
    {#if outcome !== undefined}<Badge variant="secondary">{outcome}</Badge>{/if}
    {#if row.waiting}<Badge>Waiting for you</Badge>{/if}
    {#if row.sessionId !== undefined}
      <SessionButton sessionId={row.sessionId} describedBy="{uid}-row" />
    {/if}
    <span class="ml-auto text-xs text-muted-foreground">
      {row.actor} · <time datetime={row.at}>{formatSince(row.at, panel.now)}</time>
    </span>
  </div>
  {#if row.note !== undefined}
    <div class="ml-6 text-sm break-words text-muted-foreground">
      {#if row.waiting && row.reference !== undefined}
        <ReferenceItem
          projectId={panel.projectId}
          item={{ label: row.note, ref: row.reference }}
          live={panel.live}
        />
      {:else if chips}
        <RichText projectId={panel.projectId} text={row.note} />
      {:else}
        {row.note}
      {/if}
    </div>
  {/if}
  {#if expanded}<RowDetail id="{uid}-detail" {panel} {row} {chips} />{/if}
  {#if row.units.length > 0}
    <ul aria-label="Units of {row.title}" class="ml-5">
      {#each row.units as line (line.unitId)}
        <UnitLine {panel} rowKey={row.key} {line} />
      {/each}
    </ul>
  {/if}
  {#if row.children.length > 0}
    <ul aria-label="Requests and reviews of {row.title}" class="ml-5">
      {#each row.children as child (child.key)}
        <Self {panel} row={child} />
      {/each}
    </ul>
  {/if}
</li>
