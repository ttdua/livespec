<script lang="ts">
  import type { EnvironmentReport } from "../server/environment.ts";

  const { environment }: { environment: EnvironmentReport } = $props();
  const git = $derived(environment.git);
</script>

<section aria-label="Environment" class="flex flex-col gap-1">
  {#if git.status === "ok"}
    <p>git {git.version} is installed.</p>
  {:else}
    <p>
      {git.status === "missing"
        ? "git is missing."
        : `git ${git.version} is too old (2.32 or newer is needed).`}
    </p>
    {#if git.command !== undefined}
      <code class="rounded bg-muted px-2 py-1 font-mono select-all">{git.command}</code>
    {/if}
  {/if}
</section>
