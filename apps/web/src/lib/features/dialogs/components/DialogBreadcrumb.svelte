<script lang="ts">
  import * as Breadcrumb from "#lib/shared/components/ui/breadcrumb/index.ts";
  import { getDialogStack } from "../hooks/use-dialog-stack.svelte.ts";
  import { dialogKind } from "../kinds.ts";

  let { i }: { i: number } = $props();

  const dialogs = getDialogStack();
  const crumbs = $derived(dialogs.stack.slice(0, i + 1));
  const label = (kind: string, id: string) => `${dialogKind(kind)?.kind ?? kind}: ${id}`;
</script>

<Breadcrumb.Root class="border-b px-4 py-2">
  <Breadcrumb.List>
    {#each crumbs as crumb, index (index)}
      {#if index > 0}
        <Breadcrumb.Separator>›</Breadcrumb.Separator>
      {/if}
      <Breadcrumb.Item>
        {#if index === i}
          <Breadcrumb.Page>{label(crumb.kind, crumb.id)}</Breadcrumb.Page>
        {:else}
          <Breadcrumb.Link
            href="#"
            onclick={(e: MouseEvent) => {
              e.preventDefault();
              dialogs.closeAbove(index);
            }}
          >
            {label(crumb.kind, crumb.id)}
          </Breadcrumb.Link>
        {/if}
      </Breadcrumb.Item>
    {/each}
  </Breadcrumb.List>
</Breadcrumb.Root>
