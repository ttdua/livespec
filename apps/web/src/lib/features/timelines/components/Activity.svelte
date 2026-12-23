<script lang="ts">
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import { useActionFocus } from "../hooks/use-action-focus.svelte.ts";
  import { useActivity } from "../hooks/use-activity.svelte.ts";
  import { useFollowEnd } from "../hooks/use-follow-end.svelte.ts";
  import type { LiveItem } from "../hooks/use-live-refresh.svelte.ts";
  import ActivityRow from "./ActivityRow.svelte";

  interface Props {
    projectId: string;
    sessionId: string;
    live: LiveItem;
  }

  let { projectId, sessionId, live }: Props = $props();
  const uid = $props.id();
  const activity = useActivity(() => sessionId, {
    version: () => live.version(),
    latest: () => live.latest(),
  });
  const follow = useFollowEnd();
  let heading = $state<HTMLElement | null>(null);
  let older = $state<HTMLElement | null>(null);
  useActionFocus(() => activity.log?.hasOlder, { group: () => older, heading: () => heading });
</script>

<section aria-labelledby={uid} class="flex min-h-0 flex-1 flex-col text-sm">
  <h3 bind:this={heading} tabindex="-1" id={uid} class="px-4 pt-3 font-medium">Activity</h3>
  <div
    class="min-h-0 flex-1 overflow-y-auto px-4 pb-3 [overflow-anchor:none]"
    {@attach follow.attach}
  >
    <div class="flow-root">
      {#if activity.log !== undefined}
        {#if activity.log.hasOlder}
          <div bind:this={older} tabindex="-1" class="pt-2">
            <Button
              variant="outline"
              size="sm"
              aria-disabled={activity.loadingOlder}
              class="aria-disabled:opacity-50"
              onclick={() => void activity.loadOlder()}
            >
              Load older
            </Button>
          </div>
        {/if}
        {#if activity.olderFailed}
          <p role="alert" class="text-destructive">Older activity could not be loaded</p>
        {/if}
        {#if activity.log.rows.length === 0}
          <p class="text-muted-foreground">None</p>
        {:else}
          <ol aria-labelledby={uid} class="divide-y">
            {#each activity.log.rows as row (row.seq)}
              <ActivityRow {projectId} {sessionId} {row} />
            {/each}
          </ol>
        {/if}
      {:else if activity.failed}
        <p role="alert" class="text-destructive">Activity unavailable</p>
      {:else}
        <p class="text-muted-foreground">Loading…</p>
      {/if}
    </div>
  </div>
</section>
