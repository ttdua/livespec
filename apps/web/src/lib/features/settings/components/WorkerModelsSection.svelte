<script lang="ts">
  import { useOpenModel } from "../hooks/use-open-model.svelte.ts";
  import { useRuntimes } from "../hooks/use-runtimes.svelte.ts";
  import WorkerModelForm from "./WorkerModelForm.svelte";
  import WorkerModelRow from "./WorkerModelRow.svelte";

  const runtimes = useRuntimes();
  const pool = $derived(await runtimes.pool);
  const editor = useOpenModel();
</script>

<section class="flex flex-col gap-3" aria-labelledby="worker-models-title">
  <h2 {@attach editor.heading} id="worker-models-title" tabindex="-1" class="text-lg font-medium">
    Worker models
  </h2>
  {#each pool.runtimes as runtime (runtime.id)}
    <h3 class="text-sm font-medium">{runtime.id}</h3>
    <ul class="flex flex-col gap-2" aria-label="Models of {runtime.id}">
      {#each runtime.models as model (model.modelId)}
        <WorkerModelRow {model} onedit={(trigger) => editor.open(model, trigger)} />
      {:else}
        <li class="text-muted-foreground text-sm">No models yet.</li>
      {/each}
    </ul>
  {:else}
    <p class="text-muted-foreground text-sm">Add a runtime to list its models.</p>
  {/each}
  {#if editor.model !== null}
    {#key editor.model}
      <div {@attach editor.reveal}>
        <WorkerModelForm model={editor.model} close={editor.close} />
      </div>
    {/key}
  {/if}
</section>
