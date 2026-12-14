<script lang="ts">
  import type { AddProjectView } from "../hooks/use-add-project.svelte.ts";

  let { add }: { add: AddProjectView } = $props();

  const outcome = $derived(add.search.results === undefined ? undefined : await add.search.results);
  const missingText = (missing: readonly ("push" | "issues")[]) =>
    missing.map((m) => (m === "push" ? "Missing push access" : "Missing issue access")).join(", ");
</script>

{#if outcome === undefined}
  <p class="text-sm text-muted-foreground">Choose a connection to search its repositories.</p>
{:else if outcome.failure !== undefined}
  <p class="text-sm text-destructive" role="alert">
    Could not list repositories: {outcome.failure}
  </p>
{:else if outcome.repositories.length === 0}
  <p class="text-sm text-muted-foreground">No repository matches.</p>
{:else}
  <ul class="flex flex-col gap-1" aria-label="Repositories">
    {#each outcome.repositories as repository (repository.name)}
      <li>
        <label class="flex items-center gap-2 rounded px-2 py-1 hover:bg-muted">
          <input
            {...add.fields.repository.as("radio", repository.name)}
            disabled={!repository.selectable}
          />
          <span class={repository.selectable ? "" : "text-muted-foreground"}>
            {repository.name}
          </span>
          {#if repository.private}
            <span class="text-xs text-muted-foreground">private</span>
          {/if}
          {#if !repository.selectable}
            <span class="text-xs text-destructive">{missingText(repository.missing)}</span>
          {/if}
        </label>
      </li>
    {/each}
  </ul>
{/if}
