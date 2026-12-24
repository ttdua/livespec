<script lang="ts">
  import type { LibraryServerView } from "@livespec/mcp-library";
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import { DAEMON_VARIABLE_WARNING, STORED_TEXT_HINT } from "../domain/copy.ts";
  import { daemonVariables, headerLines } from "../domain/format.ts";
  import { issuesFor, rootIssues } from "../domain/issues.ts";
  import type { ServerSaveForm } from "../hooks/use-mcp-library.svelte.ts";
  import FieldIssues from "./FieldIssues.svelte";
  import SettingsField from "./SettingsField.svelte";

  interface Props {
    form: ServerSaveForm;
    /** The server to edit; none for the add form. */
    server?: LibraryServerView;
  }

  let { form, server }: Props = $props();
  const fields = $derived(form.fields);
  const all = $derived(fields.allIssues());
  const stdio = $derived(server?.transport.kind === "stdio" ? server.transport : undefined);
  const http = $derived(server?.transport.kind === "http" ? server.transport : undefined);
  const transport = $derived(fields.transport.value() ?? server?.transport.kind ?? "stdio");
  const variablesText = $derived(fields.variables.value() ?? server?.variables.join("\n") ?? "");
  const inputClass = "border-input bg-background h-8 rounded-lg border px-2 text-sm";
  const areaClass = "border-input bg-background min-h-16 rounded-lg border px-2 py-1 text-sm";
</script>

<form
  {...form}
  class="flex max-w-md flex-col gap-3 pt-2"
  aria-label={server === undefined ? "Add a server" : `Edit ${server.name}`}
>
  {#if server !== undefined}<input {...fields.originalName.as("hidden", server.name)} />{/if}
  <FieldIssues issues={rootIssues(all)} />
  <SettingsField label="Name" issues={issuesFor(all, "name")}>
    {#snippet control(aria)}
      <input
        {...fields.name.as("text", server?.name ?? "")}
        {...aria}
        readonly={server !== undefined}
        class={inputClass}
      />
    {/snippet}
  </SettingsField>
  <SettingsField label="Transport" issues={issuesFor(all, "transport")}>
    {#snippet control(aria)}
      <select
        {...fields.transport.as("select", server?.transport.kind ?? "stdio")}
        {...aria}
        defaultValue={server?.transport.kind ?? "stdio"}
        class={inputClass}
      >
        <option value="stdio">stdio</option>
        <option value="http">http</option>
      </select>
    {/snippet}
  </SettingsField>
  {#if transport === "http"}
    <SettingsField label="URL" issues={issuesFor(all, "url")}>
      {#snippet control(aria)}
        <input {...fields.url.as("text", http?.url ?? "")} {...aria} class={inputClass} />
      {/snippet}
    </SettingsField>
    <SettingsField label="Headers" note={STORED_TEXT_HINT} issues={issuesFor(all, "headers")}>
      {#snippet control(aria)}
        <textarea
          {...fields.headers.as("text", headerLines(http?.headers ?? {}))}
          {...aria}
          class={areaClass}></textarea>
      {/snippet}
    </SettingsField>
  {:else}
    <SettingsField label="Command" issues={issuesFor(all, "command")}>
      {#snippet control(aria)}
        <input {...fields.command.as("text", stdio?.command ?? "")} {...aria} class={inputClass} />
      {/snippet}
    </SettingsField>
    <SettingsField label="Arguments" note={STORED_TEXT_HINT} issues={issuesFor(all, "args")}>
      {#snippet control(aria)}
        <textarea
          {...fields.args.as("text", stdio?.args.join("\n") ?? "")}
          {...aria}
          class={areaClass}></textarea>
      {/snippet}
    </SettingsField>
  {/if}
  <SettingsField label="Variables" issues={issuesFor(all, "variables")}>
    {#snippet control(aria)}
      <textarea
        {...fields.variables.as("text", server?.variables.join("\n") ?? "")}
        {...aria}
        class={areaClass}></textarea>
    {/snippet}
  </SettingsField>
  {#each daemonVariables(variablesText) as variable (variable)}
    <p class="text-xs text-amber-600">{variable}: {DAEMON_VARIABLE_WARNING}</p>
  {/each}
  <div class="flex items-center gap-3">
    <Button type="submit" size="sm" disabled={form.pending > 0}
      >{server === undefined ? "Add server" : "Save"}</Button
    >
    {#if form.result !== undefined}<p role="status" class="text-sm">
        Saved {form.result.saved}.
      </p>{/if}
  </div>
</form>
