<script lang="ts">
  import { issuesFor, type FormFieldIssue } from "../domain/issues.ts";
  import type { ProviderOpening } from "../hooks/use-open-provider.svelte.ts";
  import type { ProviderFormHook } from "../hooks/use-provider-form.svelte.ts";
  import { AUTH_MODES, KEY_HEADERS, WIRES } from "../schemas/orchestrator-provider.schema.ts";
  import ProviderHeaderRows from "./ProviderHeaderRows.svelte";
  import ProviderModelRows from "./ProviderModelRows.svelte";
  import SettingsField from "./SettingsField.svelte";

  interface Props {
    hook: ProviderFormHook;
    opening: ProviderOpening;
    issues: readonly FormFieldIssue[] | undefined;
  }

  let { hook, opening, issues }: Props = $props();
  const fields = $derived(hook.form.fields);
  const stored = $derived(opening.provider?.kind === "custom" ? opening.provider : undefined);
  const wire = $derived(stored?.wire ?? WIRES[0]);
  const auth = $derived(stored?.auth ?? AUTH_MODES[0]);
  const keyHeader = $derived(stored?.keyHeader ?? KEY_HEADERS[0]);
  const inputClass = "border-input bg-background h-8 rounded-lg border px-2 text-sm";
</script>

<SettingsField label="API" issues={issuesFor(issues, "wire")}>
  {#snippet control(aria)}
    <select {...fields.wire.as("select", wire)} {...aria} defaultValue={wire} class={inputClass}>
      {#each WIRES as option (option)}<option value={option}>{option}</option>{/each}
    </select>
  {/snippet}
</SettingsField>
<SettingsField label="Base URL" issues={issuesFor(issues, "baseUrl")}>
  {#snippet control(aria)}
    <input
      {...fields.baseUrl.as("text", stored?.baseUrl ?? "")}
      {...aria}
      oninput={hook.urlEdited}
      class={inputClass}
    />
  {/snippet}
</SettingsField>
<SettingsField label="Authentication" issues={issuesFor(issues, "auth")}>
  {#snippet control(aria)}
    <select {...fields.auth.as("select", auth)} {...aria} defaultValue={auth} class={inputClass}>
      {#each AUTH_MODES as option (option)}<option value={option}>{option}</option>{/each}
    </select>
  {/snippet}
</SettingsField>
<SettingsField
  label="Key header"
  note="x-api-key works with anthropic-messages only."
  issues={issuesFor(issues, "keyHeader")}
>
  {#snippet control(aria)}
    <select
      {...fields.keyHeader.as("select", keyHeader)}
      {...aria}
      defaultValue={keyHeader}
      class={inputClass}
    >
      {#each KEY_HEADERS as option (option)}<option value={option}>{option}</option>{/each}
    </select>
  {/snippet}
</SettingsField>
<ProviderHeaderRows fields={fields.headers} headers={opening.headers} {issues} />
<ProviderModelRows fields={fields.models} models={opening.models} {issues} />
