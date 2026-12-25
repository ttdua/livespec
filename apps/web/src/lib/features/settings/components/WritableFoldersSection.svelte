<script lang="ts">
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import { toLines } from "../domain/folder-lines.ts";
  import { issuesFor, rootIssues } from "../domain/issues.ts";
  import { useWritableFolders } from "../hooks/use-writable-folders.svelte.ts";
  import type { ProjectSettingsView } from "../settings.types.ts";
  import FieldIssues from "./FieldIssues.svelte";
  import SettingsField from "./SettingsField.svelte";

  interface Props {
    view: ProjectSettingsView;
  }

  let { view }: Props = $props();
  const folders = useWritableFolders(() => view.project.id);
  const form = $derived(folders.form);
  const all = $derived(form.fields.allIssues());
</script>

<section class="flex flex-col gap-3" aria-labelledby="writable-folders-title">
  <h3 id="writable-folders-title" class="text-lg font-medium">Writable folders</h3>
  <p class="text-muted-foreground text-sm">
    Reviewers and verifiers may write to these folders of the worktree, besides the build folders
    git ignores.
  </p>
  <form {...form} class="flex max-w-md flex-col gap-2">
    <input {...form.fields.projectId.as("hidden", view.project.id)} />
    <input {...form.fields.expectedVersion.as("hidden", view.project.settingsVersion)} />
    <FieldIssues issues={rootIssues(all)} />
    <SettingsField label="Folders, one per line" issues={issuesFor(all, "folders")}>
      {#snippet control(aria)}
        <textarea
          {...form.fields.folders.as("text", toLines(view.project.writableFolders))}
          {...aria}
          class="border-input bg-background min-h-24 rounded-lg border px-2 py-1 text-sm"
        ></textarea>
      {/snippet}
    </SettingsField>
    <div>
      <Button type="submit" size="sm" disabled={form.pending > 0}>Save folders</Button>
    </div>
  </form>
</section>
