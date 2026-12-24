<script lang="ts">
  import type { MainPanelProps } from "#lib/features/dialogs/index.ts";
  import { ReferenceChip, ShapingLabel } from "#lib/features/references/index.ts";
  import * as Collapsible from "#lib/shared/components/ui/collapsible/index.ts";
  import { referencedItems } from "../domain/related.ts";
  import { useChat } from "../hooks/use-chat.svelte.ts";

  let { item }: MainPanelProps = $props();
  const projectId = $derived(item.ref.id);
  // The same instances as the main panel's: remote queries share one cache entry per argument.
  const chat = useChat(() => projectId, false);
  const related = $derived(chat.related);
  const groups = $derived(referencedItems(chat.pages.entries));
</script>

{#snippet heading(text: string)}
  <Collapsible.Trigger class="w-full text-left text-sm font-medium">{text}</Collapsible.Trigger>
{/snippet}

{#if chat.ready}
  <div class="flex flex-col gap-2 p-4">
    <Collapsible.Root open role="group" aria-label="Waiting for you">
      {@render heading("Waiting for you")}
      <Collapsible.Content class="mt-1 flex flex-col gap-2">
        {#each related?.waiting ?? [] as row (row.id)}
          <div class="flex flex-col items-start gap-0.5 text-sm">
            <ReferenceChip
              {projectId}
              label={row.ask}
              reference={{ kind: "request", id: row.id, version: 1 }}
              trackVersion={false}
            />
            <span class="text-xs text-muted-foreground">{row.whyNow}</span>
          </div>
        {:else}
          <p class="text-sm text-muted-foreground">None</p>
        {/each}
      </Collapsible.Content>
    </Collapsible.Root>
    <Collapsible.Root open role="group" aria-label="Running now">
      {@render heading("Running now")}
      <Collapsible.Content class="mt-1 flex flex-col gap-2">
        {#each related?.running ?? [] as row (row.kind + "/" + row.id)}
          <div class="flex flex-col items-start gap-0.5 text-sm">
            {#if row.kind === "change"}
              <ReferenceChip
                {projectId}
                label={row.title}
                reference={{ kind: "change", id: row.id, version: 1 }}
                trackVersion={false}
              />
            {:else}
              <ShapingLabel id={row.id} title={row.title} status={row.status} />
            {/if}
            {#if row.kind === "change" && row.status !== ""}
              <span class="text-xs text-muted-foreground">{row.status}</span>
            {/if}
          </div>
        {:else}
          <p class="text-sm text-muted-foreground">None</p>
        {/each}
      </Collapsible.Content>
    </Collapsible.Root>
    <Collapsible.Root open role="group" aria-label="In this conversation">
      {@render heading("In this conversation")}
      <Collapsible.Content class="mt-1 flex flex-col gap-2">
        {#if chat.pages.error !== undefined}
          <p class="text-sm text-muted-foreground">Unavailable</p>
        {/if}
        {#each groups as group (group.kind)}
          <div class="flex flex-col items-start gap-1">
            <span class="text-xs text-muted-foreground">{group.kind}</span>
            {#each group.items as entry (entry.reference.kind + "/" + entry.reference.id)}
              <ReferenceChip
                {projectId}
                label={entry.label ?? entry.reference.id}
                reference={entry.reference}
                trackVersion={entry.tracked !== false}
              />
            {/each}
          </div>
        {:else}
          {#if chat.pages.error === undefined}
            <p class="text-sm text-muted-foreground">None</p>
          {/if}
        {/each}
      </Collapsible.Content>
    </Collapsible.Root>
  </div>
{/if}
