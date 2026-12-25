<script lang="ts">
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import { rootIssues } from "../domain/issues.ts";
  import { useSpecInit } from "../hooks/use-spec-init.svelte.ts";
  import type { ProjectSettingsView } from "../settings.types.ts";
  import FieldIssues from "./FieldIssues.svelte";
  import ProjectDeleteForm from "./ProjectDeleteForm.svelte";

  interface Props {
    view: ProjectSettingsView;
  }

  let { view }: Props = $props();
  const specInit = useSpecInit(() => view.project.id);
  const form = specInit.form;
  const state = $derived(view.specInit);
  const open = $derived(state.available ? state.openChange : null);
  const disabled = $derived(!state.available || open !== null);
</script>

<section class="flex flex-col gap-3" aria-labelledby="maintenance-title">
  <h3 id="maintenance-title" class="text-lg font-medium">Maintenance</h3>
  <form {...form} class="flex flex-col gap-2">
    <input {...form.fields.projectId.as("hidden", view.project.id)} />
    <FieldIssues issues={rootIssues(form.fields.allIssues())} />
    <div><Button type="submit" size="sm" {disabled}>Init specs</Button></div>
    {#if !state.available}
      <p class="text-sm">{state.reason}</p>
    {:else if open !== null}
      <p class="text-sm">Spec init is already open: {open.name}</p>
    {/if}
    {#if form.result !== undefined}
      <p role="status" class="text-sm">Started {form.result.started.name}</p>
    {/if}
  </form>
  <ProjectDeleteForm {view} />
</section>
