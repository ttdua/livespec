<script lang="ts">
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import { PACK_LOCKED } from "../domain/copy.ts";
  import { currentVersionNumber } from "../domain/format.ts";
  import { rootIssues } from "../domain/issues.ts";
  import { usePackSwitch } from "../hooks/use-pack-switch.svelte.ts";
  import type { ProjectSettingsView } from "../settings.types.ts";
  import FieldIssues from "./FieldIssues.svelte";

  interface Props {
    view: ProjectSettingsView;
  }

  let { view }: Props = $props();
  const pack = usePackSwitch(() => view.project.id);
  const form = pack.form;
  const locked = $derived(view.packs.holders.length > 0);
</script>

<section class="flex flex-col gap-3" aria-labelledby="pack-title">
  <h3 id="pack-title" class="text-lg font-medium">Workflow pack</h3>
  <form {...form} class="flex flex-col gap-2">
    <input {...form.fields.projectId.as("hidden", view.project.id)} />
    <input {...form.fields.expectedVersion.as("hidden", view.project.settingsVersion)} />
    <FieldIssues issues={rootIssues(form.fields.allIssues())} />
    <fieldset class="flex flex-col gap-1" disabled={locked}>
      <legend class="sr-only">Workflow pack</legend>
      {#each view.packs.packs as entry (entry.pack.id)}
        <label class="flex items-center gap-2 text-sm">
          <input
            {...form.fields.packId.as(
              "radio",
              entry.pack.id,
              entry.pack.id === view.project.workflowPack,
            )}
          />
          {entry.pack.name}
          <span class="text-muted-foreground">version {currentVersionNumber(entry) ?? "?"}</span>
          {#if entry.pack.id === view.project.workflowPack}<strong>(current)</strong>{/if}
        </label>
      {/each}
    </fieldset>
    {#if locked}
      <p class="text-sm">{PACK_LOCKED}</p>
      <ul class="text-sm">
        {#each view.packs.holders as holder (holder.kind + holder.id)}
          <li>{holder.kind}: {holder.title ?? holder.id}</li>
        {/each}
      </ul>
    {/if}
    <div>
      <Button type="submit" size="sm" disabled={locked || form.pending > 0}>Switch pack</Button>
    </div>
  </form>
</section>
