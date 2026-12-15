<script lang="ts">
  import { resolve } from "$app/paths";
  import WaitingBadge from "./WaitingBadge.svelte";

  let { id, name }: { id: string; name: string } = $props();
</script>

<header class="flex items-center gap-3">
  <h1 class="text-lg font-semibold">{name}</h1>
  <WaitingBadge projectId={id} />
  <a href={resolve("/projects/[project]/settings", { project: id })} class="ml-auto text-sm">Settings</a>
</header>
