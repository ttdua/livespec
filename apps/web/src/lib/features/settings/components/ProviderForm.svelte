<script lang="ts">
  import { untrack } from "svelte";
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import { KEY_WAS_CLEARED, originQuestion } from "../domain/copy.ts";
  import { issuesFor, rootIssues } from "../domain/issues.ts";
  import type { ProviderOpening } from "../hooks/use-open-provider.svelte.ts";
  import { useProviderForm } from "../hooks/use-provider-form.svelte.ts";
  import FieldIssues from "./FieldIssues.svelte";
  import ProviderCustomFields from "./ProviderCustomFields.svelte";
  import SettingsField from "./SettingsField.svelte";

  interface Props {
    opening: ProviderOpening;
    close: (opening?: ProviderOpening) => void;
  }

  let { opening, close }: Props = $props();
  const opened = untrack(() => opening);
  const { provider } = opened;
  const hook = useProviderForm(opened, () => close(opened));
  const { form, clear, firstBuiltin } = hook;
  const fields = form.fields;
  const all = $derived(fields.allIssues());
  const title = provider === null ? "Add a provider" : `Edit ${provider.id}`;
  const choosesBuiltin = $derived(provider === null && hook.kind === "builtin");
  const inputClass = "border-input bg-background h-8 rounded-lg border px-2 text-sm";
</script>

<div class="flex max-w-md flex-col gap-3 rounded-lg border p-3">
  <h3 class="text-sm font-medium">{title}</h3>
  <form {...form} tabindex="-1" class="flex flex-col gap-3 outline-none" aria-label={title}>
    <FieldIssues issues={rootIssues(all)} />
    {#if hook.gone !== undefined}
      <p role="alert" class="text-destructive text-xs">{hook.gone}</p>
    {/if}
    {#if provider === null}
      <SettingsField label="Kind" issues={issuesFor(all, "kind")}>
        {#snippet control(aria)}
          <select
            {...fields.kind.as("select", "builtin")}
            {...aria}
            defaultValue="builtin"
            onchange={hook.kindChosen}
            class={inputClass}
          >
            <option value="builtin">Built-in</option>
            <option value="custom">Custom</option>
          </select>
        {/snippet}
      </SettingsField>
    {:else}
      <input {...fields.originalId.as("hidden", provider.id)} />
      <input {...fields.kind.as("hidden", provider.kind)} />
      <FieldIssues issues={issuesFor(all, "kind")} />
    {/if}
    <SettingsField label="Provider id" issues={issuesFor(all, "id")}>
      {#snippet control(aria)}
        {#if choosesBuiltin}
          <select
            {...fields.id.as("select", firstBuiltin?.id ?? "")}
            {...aria}
            defaultValue={firstBuiltin?.id ?? ""}
            onchange={hook.builtinChosen}
            class={inputClass}
          >
            {#each hook.builtins as choice (choice.id)}
              <option value={choice.id}>{choice.id}</option>
            {/each}
          </select>
        {:else}
          <input
            {...fields.id.as("text", provider?.id ?? "")}
            {...aria}
            readonly={provider !== null}
            class={inputClass}
          />
        {/if}
      {/snippet}
    </SettingsField>
    <SettingsField label="Name" issues={issuesFor(all, "name")}>
      {#snippet control(aria)}
        <input
          {...fields.name.as("text", provider?.name ?? firstBuiltin?.name ?? "")}
          {...aria}
          class={inputClass}
        />
      {/snippet}
    </SettingsField>
    {#if hook.kind === "custom"}
      <ProviderCustomFields {hook} opening={opened} issues={all} />
    {/if}
    {#if hook.keyCleared && form.pending === 0}
      <p role="status" class="text-sm">{KEY_WAS_CLEARED}</p>
    {/if}
    <div class="flex gap-2">
      <Button type="submit" size="sm" disabled={form.pending > 0 || clear.pending > 0}>
        {provider === null ? "Add provider" : "Save"}
      </Button>
      <Button type="button" size="sm" variant="outline" onclick={() => close(opened)}>
        Cancel
      </Button>
    </div>
  </form>
  {#if provider !== null && hook.question !== null}
    <div
      {@attach hook.focus}
      role="alert"
      tabindex="-1"
      class="flex flex-col gap-2 rounded-lg border p-3 text-sm"
    >
      <p>{originQuestion(provider.id, hook.question)}</p>
      <div class="flex flex-wrap items-start gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={clear.pending > 0}
          onclick={hook.keepKey}>Keep the key and save</Button
        >
        <form {...clear} class="flex flex-col gap-1">
          <input {...clear.fields.providerId.as("hidden", provider.id)} />
          <Button type="submit" size="sm" variant="outline" disabled={clear.pending > 0}>
            Clear the key and save
          </Button>
          <FieldIssues issues={clear.fields.allIssues() ?? []} />
        </form>
      </div>
    </div>
  {/if}
</div>
