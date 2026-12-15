<script lang="ts">
  import { page } from "$app/state";
  import ProjectSettingsPage from "#lib/features/settings/components/ProjectSettingsPage.svelte";

  const id = $derived(page.params.project ?? "");
</script>

<svelte:head><title>Project settings</title></svelte:head>
<ProjectSettingsPage projectId={id} />
