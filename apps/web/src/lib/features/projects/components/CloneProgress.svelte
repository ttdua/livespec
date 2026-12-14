<script lang="ts">
  import { resolve } from "$app/paths";
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import { useCloneProgress } from "../hooks/use-clone-progress.svelte.ts";

  let { id }: { id: string } = $props();

  const progress = useCloneProgress(() => id);
  const state = $derived(progress.state);
  const outcome = $derived(state?.outcome);
  const failure = $derived(
    typeof outcome === "object" && outcome !== null ? outcome.failed : undefined,
  );
</script>

<section class="flex flex-col gap-3" aria-label="Clone progress" aria-live="polite">
  {#if state === undefined}
    <p class="text-muted-foreground">Loading…</p>
  {:else if state === null}
    <p>No clone in progress</p>
    <a class="underline underline-offset-4" href={resolve("/")}>Back to projects</a>
  {:else if outcome === "running"}
    <p>
      Cloning:
      {#if state.phase !== undefined}
        <span>{state.phase}</span>
        {#if state.percent !== undefined}<span>{state.percent}%</span>{/if}
      {:else}
        starting
      {/if}
    </p>
    <Button
      class="self-start"
      variant="outline"
      disabled={progress.cancelling}
      onclick={progress.cancel}
    >
      Cancel
    </Button>
  {:else if outcome === "succeeded"}
    <p>Project ready</p>
    <a class="underline underline-offset-4" href={resolve("/projects/[project]", { project: id })}>
      Open project
    </a>
    <div class="flex flex-col gap-1">
      <Button class="self-start" variant="outline" disabled>Initialise specs</Button>
      <p class="text-sm text-muted-foreground">Available once spec init ships</p>
    </div>
  {:else if outcome === "cancelled"}
    <p>Clone cancelled</p>
    <a class="underline underline-offset-4" href={resolve("/projects/new")}>Back to Add project</a>
  {:else}
    <p role="alert">Clone failed: {failure}</p>
    <a class="underline underline-offset-4" href={resolve("/projects/new")}>Back to Add project</a>
  {/if}
</section>
