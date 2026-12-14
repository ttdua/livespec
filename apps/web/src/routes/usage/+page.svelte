<script lang="ts">
  import { useUsagePage } from "#lib/features/usage/hooks/use-usage-page.svelte.ts";

  const page = useUsagePage();
</script>

<h1>{page.title}</h1>
