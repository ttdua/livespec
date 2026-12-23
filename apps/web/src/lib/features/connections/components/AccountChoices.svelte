<script lang="ts">
  import type { ConnectAccount } from "../hooks/use-connect-account.svelte.ts";

  let { connect }: { connect: ConnectAccount } = $props();

  const found = $derived(await connect.accounts);
  const accounts = $derived(found.accounts);
  const failures = $derived(found.failures);
  const groups = [
    { forge: "github", label: "GitHub" },
    { forge: "gitea", label: "Gitea" },
  ] as const;
  const issues = $derived(connect.fields.account.issues() ?? []);
</script>

{#each failures as failure (failure.forge)}
  <p class="text-sm text-destructive" role="alert">
    {failure.forge === "github" ? "GitHub" : "Gitea"} accounts could not be read: {failure.error
      .code}
  </p>
{/each}

{#each groups as group (group.forge)}
  {@const offered = accounts.filter((a) => a.forge === group.forge)}
  {#if offered.length > 0}
    <fieldset class="flex flex-col gap-2">
      <legend class="font-medium">{group.label}</legend>
      {#each offered as account (account.ref)}
        <label class="flex items-center gap-2">
          <input {...connect.fields.account.as("radio", account.ref)} />
          <span>{account.teaLogin ?? account.user}</span>
          <span class="text-muted-foreground">{account.host}</span>
        </label>
      {/each}
    </fieldset>
  {/if}
{/each}

{#if accounts.length === 0}
  <p class="text-muted-foreground">No account is available to connect.</p>
{/if}

{#each issues as issue (issue.message)}
  <p class="text-sm text-destructive" role="alert">{issue.message}</p>
{/each}
