<script lang="ts">
  import { ReferenceChip } from "#lib/features/references/index.ts";
  import { routingLine } from "../domain/routing-line.ts";
  import type { RedirectChoice } from "../domain/redirect.ts";
  import type { ChatEntryView, RelatedView } from "../domain/views.ts";
  import RedirectMenu from "./RedirectMenu.svelte";

  interface Props {
    projectId: string;
    entry: ChatEntryView;
    related: RelatedView | undefined;
    refusal: string | undefined;
    onRedirect: (choice: RedirectChoice) => void;
  }

  let { projectId, entry, related, refusal, onRedirect }: Props = $props();
  const line = $derived(routingLine(entry.routing, entry.waiting));
  const label = $derived(
    line.changeId === undefined ? "" : (related?.changes[line.changeId]?.name ?? line.changeId),
  );
</script>

<div class="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
  <span title={line.tooltip.join("\n")}>{line.text}</span>
  {#if line.changeId !== undefined}
    <ReferenceChip
      {projectId}
      {label}
      reference={{ kind: "change", id: line.changeId, version: 1 }}
      trackVersion={false}
    />
  {/if}
  {#if line.redirected}
    <span title={line.tooltip.join("\n")}>redirected</span>
  {/if}
  {#if line.canRedirect && entry.routing !== undefined}
    <RedirectMenu
      {projectId}
      current={entry.routing.current}
      waiting={entry.waiting}
      {related}
      {onRedirect}
    />
  {/if}
  {#if refusal !== undefined}
    <span role="alert" class="text-destructive">{refusal}</span>
  {/if}
</div>
