<script lang="ts">
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import * as DropdownMenu from "#lib/shared/components/ui/dropdown-menu/index.ts";
  import { openChangeHits, openShapings } from "../domain/redirect.ts";
  import type { RedirectChoice } from "../domain/redirect.ts";
  import { redirectOptions, type RedirectOptionId } from "../domain/redirect-options.ts";
  import type { RelatedView, RoutingView } from "../domain/views.ts";
  import { searchRefs } from "../remote/chat.remote.ts";
  import { MAX_TITLE } from "../schemas/chat.schema.ts";

  interface Props {
    projectId: string;
    current: RoutingView;
    related: RelatedView | undefined;
    onRedirect: (choice: RedirectChoice) => void;
  }

  let { projectId, current, related, onRedirect }: Props = $props();

  let step = $state<RedirectOptionId | undefined>();
  let text = $state("");
  const options = $derived(redirectOptions(current));
  // The derived value holds the query: a proxy nobody holds is collected and its cache entry evicted.
  const search = $derived(
    step === "change" ? searchRefs({ projectId, text: `chg:${text}` }) : undefined,
  );
  const changes = $derived(openChangeHits(search?.current ?? [], related));
  const shapings = $derived(step === "add-shaping" ? openShapings(related) : []);
  const title = $derived(text.trim());

  function choose(id: RedirectOptionId): void {
    if (id === "answer") return done({ decision: "reply" });
    step = id;
    text = "";
  }

  function done(choice: RedirectChoice): void {
    step = undefined;
    text = "";
    onRedirect(choice);
  }
</script>

<DropdownMenu.Root>
  <DropdownMenu.Trigger>
    {#snippet child({ props })}
      <Button {...props} variant="ghost" size="xs">Redirect</Button>
    {/snippet}
  </DropdownMenu.Trigger>
  <DropdownMenu.Content>
    {#each options as option (option.id)}
      <DropdownMenu.Item disabled={option.disabled} onSelect={() => choose(option.id)}>
        {option.label}
      </DropdownMenu.Item>
    {/each}
  </DropdownMenu.Content>
</DropdownMenu.Root>

{#if step === "change"}
  <div class="flex flex-col gap-1 rounded-md border p-2 text-sm">
    <input
      class="border-input rounded border bg-transparent px-2 py-1"
      aria-label="Search changes"
      placeholder="Search changes"
      bind:value={text}
    />
    {#each changes as change (change.id)}
      <Button
        variant="ghost"
        size="xs"
        onclick={() => done({ decision: "attach", changeId: change.id })}
      >
        {change.title}
      </Button>
    {:else}
      <p class="text-xs text-muted-foreground">No open change</p>
    {/each}
  </div>
{:else if step === "add-shaping"}
  <div class="flex flex-col gap-1 rounded-md border p-2 text-sm">
    {#each shapings as shaping (shaping.id)}
      <Button
        variant="ghost"
        size="xs"
        onclick={() => done({ decision: "shape", shapingId: shaping.id })}
      >
        {shaping.title}
      </Button>
    {:else}
      <p class="text-xs text-muted-foreground">No open Shaping</p>
    {/each}
  </div>
{:else if step === "new-shaping"}
  <form
    class="flex items-center gap-2 rounded-md border p-2 text-sm"
    onsubmit={(e) => {
      e.preventDefault();
      if (title !== "") done({ decision: "shape", title });
    }}
  >
    <input
      class="border-input min-w-0 flex-1 rounded border bg-transparent px-2 py-1"
      aria-label="Shaping title"
      placeholder="Shaping title"
      maxlength={MAX_TITLE}
      bind:value={text}
    />
    <Button type="submit" size="xs" disabled={title === ""}>Open</Button>
  </form>
{/if}
