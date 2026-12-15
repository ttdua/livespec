<script lang="ts">
  import { resolve } from "$app/paths";
  import { NotificationsToggle, useTitleBadge } from "#lib/features/notifications/index.ts";
  import { useWaitingForYou } from "../hooks/use-waiting-for-you.svelte.ts";
  import WaitingBadge from "./WaitingBadge.svelte";

  let { id, name }: { id: string; name: string } = $props();

  const waiting = useWaitingForYou(() => id);
  useTitleBadge(() => waiting.count);
</script>

<header class="flex items-center gap-3">
  <h1 class="text-lg font-semibold">{name}</h1>
  <WaitingBadge count={waiting.count} />
  <span class="ml-auto"><NotificationsToggle /></span>
  <a href={resolve("/projects/[project]/settings", { project: id })} class="text-sm">Settings</a>
</header>
