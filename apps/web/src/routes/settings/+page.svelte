<script lang="ts">
  import { page } from "$app/state";
  import SettingsPage from "#lib/features/settings/components/SettingsPage.svelte";
</script>

<svelte:head><title>Settings</title></svelte:head>
<SettingsPage params={() => page.url.searchParams} />
