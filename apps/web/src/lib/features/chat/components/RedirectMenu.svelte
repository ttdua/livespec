<script lang="ts">
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import * as DropdownMenu from "#lib/shared/components/ui/dropdown-menu/index.ts";
  import { redirectEmptyText, type RedirectChoice } from "../domain/redirect.ts";
  import { redirectOptions } from "../domain/redirect-options.ts";
  import type { RelatedView, RoutingView } from "../domain/views.ts";
  import { useRedirectMenu } from "../hooks/use-redirect-menu.svelte.ts";
  import { MAX_REDIRECT_SEARCH, MAX_TITLE } from "../schemas/chat.schema.ts";

  interface Props {
    projectId: string;
    current: RoutingView;
    waiting: boolean | undefined;
    related: RelatedView | undefined;
    onRedirect: (choice: RedirectChoice) => void;
  }

  let { projectId, current, waiting, related, onRedirect }: Props = $props();

  const menu = useRedirectMenu(
    () => projectId,
    () => related,
    (choice) => onRedirect(choice),
  );
  const options = $derived(redirectOptions(current, waiting));
</script>

<DropdownMenu.Root>
  <DropdownMenu.Trigger>
    {#snippet child({ props })}
      <Button {...props} variant="ghost" size="xs">Redirect</Button>
    {/snippet}
  </DropdownMenu.Trigger>
  <DropdownMenu.Content>
    {#each options as option (option.id)}
      <DropdownMenu.Item disabled={option.disabled} onSelect={() => menu.choose(option.id)}>
        {option.label}
      </DropdownMenu.Item>
    {/each}
  </DropdownMenu.Content>
</DropdownMenu.Root>

{#if menu.step === "change"}
  <div class="flex flex-col gap-1 rounded-md border p-2 text-sm">
    <input
      class="border-input rounded border bg-transparent px-2 py-1"
      aria-label="Search changes"
      placeholder="Search changes"
      maxlength={MAX_REDIRECT_SEARCH}
      bind:value={menu.text}
    />
    {#each menu.changes as change (change.id)}
      <Button
        variant="ghost"
        size="xs"
        onclick={() => menu.done({ decision: "attach", changeId: change.id })}
      >
        {change.title}
      </Button>
    {:else}
      <p class="text-xs text-muted-foreground">
        {redirectEmptyText(menu.step, menu.searchState)}
      </p>
    {/each}
  </div>
{:else if menu.step === "add-shaping"}
  <div class="flex flex-col gap-1 rounded-md border p-2 text-sm">
    <input
      class="border-input rounded border bg-transparent px-2 py-1"
      aria-label="Search Shapings"
      placeholder="Search Shapings"
      maxlength={MAX_REDIRECT_SEARCH}
      bind:value={menu.text}
    />
    {#each menu.shapings as shaping (shaping.id)}
      <Button
        variant="ghost"
        size="xs"
        onclick={() => menu.done({ decision: "shape", shapingId: shaping.id })}
      >
        {shaping.title}
      </Button>
    {:else}
      <p class="text-xs text-muted-foreground">
        {redirectEmptyText(menu.step, menu.searchState)}
      </p>
    {/each}
  </div>
{:else if menu.step === "new-shaping"}
  <form
    class="flex items-center gap-2 rounded-md border p-2 text-sm"
    onsubmit={(e) => {
      e.preventDefault();
      if (menu.title !== "") menu.done({ decision: "shape", title: menu.title });
    }}
  >
    <input
      class="border-input min-w-0 flex-1 rounded border bg-transparent px-2 py-1"
      aria-label="Shaping title"
      placeholder="Shaping title"
      maxlength={MAX_TITLE}
      bind:value={menu.text}
    />
    <Button type="submit" size="xs" disabled={menu.title === ""}>Open</Button>
  </form>
{/if}
