<script lang="ts">
  import type { DeciderEntry } from "@livespec/decider-system-one";
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import { rootIssues } from "../domain/issues.ts";
  import type { Deciders } from "../hooks/use-deciders.svelte.ts";
  import DeciderForm from "./DeciderForm.svelte";
  import FieldIssues from "./FieldIssues.svelte";

  interface Props {
    deciders: Deciders;
    entry: DeciderEntry;
    first: boolean;
    last: boolean;
  }

  let { deciders, entry, first, last }: Props = $props();
  const move = $derived(deciders.move(entry.id));
  const toggle = $derived(deciders.toggle(entry.id));
  const remove = $derived(deciders.remove(entry.id));
</script>

<li class="flex flex-col gap-2 rounded-lg border p-3" aria-label={entry.id}>
  <div class="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm">
    <strong>{entry.id}</strong>
    <span>{entry.enabled ? "On" : "Off"}</span>
    <span class="text-muted-foreground break-all">{entry.url}</span>
    <span>Model {entry.model}</span>
    <span>Key variable {entry.keyEnv}</span>
    <span>Timeout {entry.timeoutMs} ms</span>
  </div>
  <div class="flex flex-wrap items-start gap-3">
    <form {...move} class="flex flex-col gap-1">
      <input {...move.fields.id.as("hidden", entry.id)} />
      <div class="flex gap-2">
        <Button
          {...move.fields.direction.as("submit", "up")}
          size="xs"
          variant="outline"
          disabled={first || move.pending > 0}
          >Move up<span class="sr-only"> {entry.id}</span></Button
        >
        <Button
          {...move.fields.direction.as("submit", "down")}
          size="xs"
          variant="outline"
          disabled={last || move.pending > 0}
          >Move down<span class="sr-only"> {entry.id}</span></Button
        >
      </div>
      <FieldIssues issues={rootIssues(move.fields.allIssues())} />
    </form>
    <form {...toggle} class="flex flex-col gap-1">
      <input {...toggle.fields.id.as("hidden", entry.id)} />
      <input {...toggle.fields.enabled.as("hidden", entry.enabled ? "false" : "true")} />
      <Button type="submit" size="xs" variant="outline" disabled={toggle.pending > 0}>
        {entry.enabled ? "Turn off" : "Turn on"}<span class="sr-only"> {entry.id}</span>
      </Button>
      <FieldIssues issues={rootIssues(toggle.fields.allIssues())} />
    </form>
    <form {...remove} class="flex flex-col gap-1">
      <input {...remove.fields.id.as("hidden", entry.id)} />
      <Button type="submit" size="xs" variant="outline" disabled={remove.pending > 0}>
        Remove<span class="sr-only"> {entry.id}</span>
      </Button>
      <FieldIssues issues={rootIssues(remove.fields.allIssues())} />
    </form>
  </div>
  <details>
    <summary class="cursor-pointer text-xs underline">Edit {entry.id}</summary>
    <DeciderForm form={deciders.edit(entry.id)} {entry} />
  </details>
</li>
