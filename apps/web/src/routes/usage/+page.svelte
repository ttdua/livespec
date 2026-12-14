<script lang="ts">
  import { page } from "$app/state";
  import UsagePage from "#lib/features/usage/components/UsagePage.svelte";
</script>

<svelte:head><title>Usage</title></svelte:head>
<UsagePage params={() => page.url.searchParams} />
