<script lang="ts">
  import { resolve } from "$app/paths";
  import { useConnections } from "#lib/features/connections/index.ts";
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import { useAddProject } from "../hooks/use-add-project.svelte.ts";
  import RepositoryResults from "./RepositoryResults.svelte";

  const add = useAddProject();
  const connections = useConnections();
  const connectionList = $derived((await connections.list).connections);
  const models = $derived(await add.models);
  const select = "h-8 rounded-lg border bg-background px-2 text-sm";
</script>

{#snippet issuesOf(issues: { message: string }[] | undefined)}
  {#each issues ?? [] as issue (issue.message)}
    <p class="text-sm text-destructive" role="alert">{issue.message}</p>
  {/each}
{/snippet}

<form class="flex max-w-xl flex-col gap-5" {...add.form}>
  <div class="flex flex-col gap-1">
    <label class="text-sm font-medium" for="connection">Connection</label>
    <select id="connection" class={select} {...add.fields.connection.as("select")}>
      <option value="">Choose a connection</option>
      {#each connectionList as connection (connection.ref)}
        <option value={connection.ref}>{connection.ref}</option>
      {/each}
    </select>
    {#if connectionList.length === 0}
      <p class="text-sm text-muted-foreground">
        No connection yet. <a class="underline" href={resolve("/connections")}>Connect an account</a
        >
      </p>
    {/if}
    {@render issuesOf(add.fields.connection.issues())}
  </div>

  <fieldset class="flex flex-col gap-2">
    <legend class="text-sm font-medium">Repository</legend>
    <div class="flex items-center gap-2">
      <input
        class="h-8 flex-1 rounded-lg border bg-background px-2 text-sm"
        type="search"
        aria-label="Search repositories"
        placeholder="Search owner/name"
        bind:value={add.search.text}
      />
      <Button
        type="button"
        variant="outline"
        disabled={add.search.refreshing}
        onclick={add.search.refresh}
      >
        Refresh
      </Button>
    </div>
    <svelte:boundary>
      <RepositoryResults {add} />
      {#snippet pending()}
        <p class="text-sm text-muted-foreground">Searching…</p>
      {/snippet}
    </svelte:boundary>
    {@render issuesOf(add.fields.repository.issues())}
  </fieldset>

  <div class="flex flex-col gap-1">
    <label class="text-sm font-medium" for="model">Orchestrator model</label>
    <select id="model" class={select} {...add.fields.model.as("select")}>
      <option value="">Choose a model</option>
      {#each models as model (model.modelId)}
        <option value={model.modelId}>{model.modelId}</option>
      {/each}
    </select>
    {#if models.length === 0}
      <p class="text-sm text-muted-foreground">
        No orchestrator model exists. <a class="underline" href={resolve("/settings/pools")}
          >Add one in Settings → Pools</a
        >
      </p>
    {/if}
    {@render issuesOf(add.fields.model.issues())}
  </div>

  <Button type="submit" class="self-start" disabled={add.pending}>Add project</Button>
</form>
