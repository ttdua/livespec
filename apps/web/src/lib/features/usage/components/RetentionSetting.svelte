<script lang="ts">
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import { useRetentionForm } from "../hooks/use-retention-form.svelte.ts";

  const retention = useRetentionForm();
  const id = $props.id();
  const settings = $derived(await retention.settings);
</script>

<form {...retention.form} class="flex flex-wrap items-end gap-2">
  <input {...retention.fields.expectedVersion.as("hidden", settings.version)} />
  <label class="flex flex-col text-xs" for="{id}-days">
    Retention (days)
    <input
      id="{id}-days"
      {...retention.fields.retentionDays.as("number", settings.value.retentionDays)}
      aria-invalid={retention.fields.retentionDays.issues() === undefined ? undefined : "true"}
      aria-describedby={retention.fields.retentionDays.issues() === undefined
        ? undefined
        : `${id}-days-error`}
      class="border-input bg-background h-8 rounded-lg border px-2 text-sm"
    />
  </label>
  <Button type="submit" size="sm">Save</Button>
  {#each retention.fields.retentionDays.issues() ?? [] as issue, i (i)}
    <p id={i === 0 ? `${id}-days-error` : undefined} role="alert" class="text-destructive text-xs">
      {issue.message}
    </p>
  {/each}
  {#each retention.fields.allIssues() ?? [] as issue, i (i)}
    {#if issue.path.length === 0}
      <p role="alert" class="text-destructive text-xs">{issue.message}</p>
    {/if}
  {/each}
</form>
