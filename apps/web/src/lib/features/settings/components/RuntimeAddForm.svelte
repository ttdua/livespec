<script lang="ts">
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import { issuesFor, rootIssues } from "../domain/issues.ts";
  import { CUSTOM_RUNTIME_KEY } from "../domain/worker-pool.ts";
  import type { RuntimeAddHandle } from "../hooks/use-runtimes.svelte.ts";
  import type { WorkerPoolView } from "../settings.types.ts";
  import FieldIssues from "./FieldIssues.svelte";
  import RuntimeFields from "./RuntimeFields.svelte";
  import SettingsField from "./SettingsField.svelte";

  interface Props {
    form: RuntimeAddHandle;
    choices: WorkerPoolView["choices"];
  }

  let { form, choices }: Props = $props();
  const fields = $derived(form.fields);
  const all = $derived(fields.allIssues());
  const first = $derived(choices[0]?.key ?? CUSTOM_RUNTIME_KEY);
  const custom = $derived((fields.runtime.value() ?? first) === CUSTOM_RUNTIME_KEY);
  const inputClass = "border-input bg-background h-8 rounded-lg border px-2 text-sm";
  const newRuntime = { command: "", args: [], skillDelivery: "flag", sessionLimit: 1 } as const;
</script>

<form {...form} class="preflight flex max-w-md flex-col gap-3" aria-label="Add a runtime">
  <FieldIssues issues={rootIssues(all)} />
  {#if form.result?.gone !== undefined && all === undefined}
    <p role="alert" class="text-destructive text-xs">{form.result.gone}</p>
  {/if}
  <SettingsField label="Runtime" issues={issuesFor(all, "runtime")}>
    {#snippet control(aria)}
      <select
        {...fields.runtime.as("select", first)}
        {...aria}
        defaultValue={first}
        class={inputClass}
      >
        {#each choices as choice (choice.key)}
          <option value={choice.key}>{choice.label}</option>
        {/each}
      </select>
    {/snippet}
  </SettingsField>
  {#if custom}
    <SettingsField label="Id" issues={issuesFor(all, "id")}>
      {#snippet control(aria)}
        <input {...fields.id.as("text")} {...aria} class={inputClass} />
      {/snippet}
    </SettingsField>
    <RuntimeFields {fields} issues={all} values={newRuntime} />
  {/if}
  <div>
    <Button type="submit" size="sm" disabled={form.pending > 0}>
      {form.pending > 0 ? "Checking…" : "Add runtime"}
    </Button>
  </div>
</form>
