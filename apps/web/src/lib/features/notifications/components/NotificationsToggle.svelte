<script lang="ts">
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import { getNotificationPermission } from "../hooks/use-notification-permission.svelte.ts";

  const permission = getNotificationPermission();

  function turnOn() {
    permission.request().catch(() => {});
  }
</script>

{#if permission.state === "default"}
  <Button variant="outline" size="sm" onclick={turnOn}>Turn on notifications</Button>
{:else if permission.state === "granted"}
  <span class="text-sm text-muted-foreground">Notifications on</span>
{:else if permission.state === "denied"}
  <span class="text-sm text-muted-foreground">Notifications blocked by the browser</span>
{/if}
