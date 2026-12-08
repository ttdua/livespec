<script lang="ts">
  import * as Breadcrumb from "#lib/shared/components/ui/breadcrumb/index.ts";
  import { getDialogStack } from "../hooks/use-dialog-stack.svelte.ts";
  import BreadcrumbTitle from "./BreadcrumbTitle.svelte";

  let { i }: { i: number } = $props();

  const dialogs = getDialogStack();
  const crumbs = $derived(dialogs.stack.slice(0, i + 1));
</script>

<Breadcrumb.Root class="border-b py-2 pr-12 pl-4">
  <Breadcrumb.List>
    {#each crumbs as crumb, index (index)}
      {#if index > 0}
        <Breadcrumb.Separator>›</Breadcrumb.Separator>
      {/if}
      <Breadcrumb.Item>
        {#if index === i}
          <Breadcrumb.Page><BreadcrumbTitle {crumb} /></Breadcrumb.Page>
        {:else}
          <Breadcrumb.Link
            href="#"
            onclick={(e: MouseEvent) => {
              e.preventDefault();
              dialogs.closeAbove(index);
            }}
          >
            <BreadcrumbTitle {crumb} />
          </Breadcrumb.Link>
        {/if}
      </Breadcrumb.Item>
    {/each}
  </Breadcrumb.List>
</Breadcrumb.Root>
