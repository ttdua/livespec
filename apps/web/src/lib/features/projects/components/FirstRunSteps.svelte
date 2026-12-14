<script lang="ts">
  import { resolve } from "$app/paths";
  import { useConnections } from "#lib/features/connections/index.ts";
  import { EnvironmentStatus, getEnvironment } from "#lib/features/environment/index.ts";
  import { Badge } from "#lib/shared/components/ui/badge/index.ts";
  import { Button, buttonVariants } from "#lib/shared/components/ui/button/index.ts";

  const connections = useConnections();
  const environment = $derived(await getEnvironment());
  const connected = $derived((await connections.list).connections.length > 0);
  const environmentOk = $derived(environment.git.status === "ok");
  const ready = $derived(environmentOk && connected);
</script>

<ol class="flex flex-col gap-4" aria-label="First run steps">
  <li class="flex flex-col gap-2 rounded-lg border p-3" aria-label="Step Environment">
    <div class="flex items-center gap-2">
      <h2 class="font-medium">1. Environment</h2>
      <Badge variant={environmentOk ? "secondary" : "destructive"}>
        {environmentOk ? "ok" : "needs attention"}
      </Badge>
    </div>
    <EnvironmentStatus {environment} />
  </li>
  <li class="flex flex-col gap-2 rounded-lg border p-3" aria-label="Step Connections">
    <div class="flex items-center gap-2">
      <h2 class="font-medium">2. Connections</h2>
      <Badge variant={connected ? "secondary" : "destructive"}>
        {connected ? "ok" : "no connection"}
      </Badge>
    </div>
    {#if !connected}
      <a class="underline underline-offset-4" href={resolve("/connections")}>Connect an account</a>
    {/if}
  </li>
  <li class="flex flex-col gap-2 rounded-lg border p-3" aria-label="Step Add project">
    <h2 class="font-medium">3. Add project</h2>
    {#if ready}
      <a class={buttonVariants({ class: "self-start" })} href={resolve("/projects/new")}>
        Add project
      </a>
    {:else}
      <Button class="self-start" disabled>Add project</Button>
      <p class="text-sm text-muted-foreground">Finish the steps above first.</p>
    {/if}
  </li>
</ol>
