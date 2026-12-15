<script lang="ts">
  import type { ListedConnection } from "@livespec/forge";
  import { Badge } from "#lib/shared/components/ui/badge/index.ts";
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import { useCheckAgain } from "../hooks/use-check-again.svelte.ts";
  import ScopeFix from "./ScopeFix.svelte";

  let { connection }: { connection: ListedConnection } = $props();

  const check = useCheckAgain(() => connection.ref);
  const report = $derived(connection.scope?.report);
  const who = $derived(connection.teaLogin ?? connection.user);
</script>

<li class="flex flex-col gap-2 rounded-lg border p-3">
  <div class="flex items-center gap-3">
    <div class="flex min-w-0 flex-1 flex-col">
      <span class="font-medium">{connection.ref}</span>
      <span class="text-sm text-muted-foreground">
        {connection.forge === "github" ? "GitHub" : "Gitea"} · {connection.host} · {who}
      </span>
    </div>
    <Button variant="outline" size="sm" disabled={check.checking} onclick={check.run}>
      Check again
    </Button>
  </div>

  {#if report === undefined}
    <Badge variant="secondary" class="self-start">Not checked</Badge>
  {:else if report.status === "ok"}
    <span class="text-sm">All required scopes granted</span>
  {:else if report.status === "missing"}
    <div class="flex flex-wrap items-center gap-2 text-sm">
      <span>Missing scopes:</span>
      {#each report.missing as scope (scope)}
        <Badge variant="destructive">{scope}</Badge>
      {/each}
    </div>
    <ScopeFix fix={report.fix} />
  {:else}
    <span class="text-sm">Scopes unknown: {report.reason}</span>
  {/if}

  {#if connection.scope !== undefined}
    <span class="text-xs text-muted-foreground">
      Checked <time datetime={connection.scope.checkedAt.toISOString()}>
        {connection.scope.checkedAt.toLocaleString()}
      </time>
    </span>
  {/if}

  {#if check.failure !== undefined}
    <p class="text-sm text-destructive" role="alert">Check failed: {check.failure}</p>
  {/if}
</li>
