<script lang="ts">
  import type { DeciderStrategy } from "@livespec/decider-system-one";
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import { issuesFor, rootIssues } from "../domain/issues.ts";
  import type { StrategySaveForm } from "../hooks/use-deciders.svelte.ts";
  import { STRATEGIES } from "../schemas/decider.schema.ts";
  import FieldIssues from "./FieldIssues.svelte";
  import SettingsField from "./SettingsField.svelte";

  interface Props {
    form: StrategySaveForm;
    strategy: DeciderStrategy;
  }

  let { form, strategy }: Props = $props();
</script>

<form {...form} class="flex max-w-md flex-col gap-2">
  <FieldIssues issues={rootIssues(form.fields.allIssues())} />
  <SettingsField label="Strategy" issues={issuesFor(form.fields.allIssues(), "strategy")}>
    {#snippet control(aria)}
      <select
        {...form.fields.strategy.as("select", strategy)}
        {...aria}
        defaultValue={strategy}
        class="border-input bg-background h-8 rounded-lg border px-2 text-sm"
      >
        {#each STRATEGIES as option (option)}
          <option value={option}>{option}</option>
        {/each}
      </select>
    {/snippet}
  </SettingsField>
  <div><Button type="submit" size="sm" disabled={form.pending > 0}>Save</Button></div>
</form>
