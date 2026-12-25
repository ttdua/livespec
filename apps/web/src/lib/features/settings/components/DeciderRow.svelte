<script lang="ts">
  import type { DeciderEntry } from "@livespec/decider-system-one";
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import { rootIssues } from "../domain/issues.ts";
  import type { Deciders } from "../hooks/use-deciders.svelte.ts";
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
    <form {...move.attributes} class="flex flex-col gap-1">
      <input {...move.form.fields.id.as("hidden", entry.id)} />
      <div class="flex gap-2">
        <Button
          {...move.form.fields.direction.as("submit", "up")}
          size="xs"
          variant="outline"
          disabled={first || move.form.pending > 0}
          >Move up<span class="sr-only"> {entry.id}</span></Button
        >
        <Button
          {...move.form.fields.direction.as("submit", "down")}
          size="xs"
          variant="outline"
          disabled={last || move.form.pending > 0}
          >Move down<span class="sr-only"> {entry.id}</span></Button
        >
      </div>
      <FieldIssues issues={rootIssues(move.form.fields.allIssues())} />
    </form>
    <form {...toggle.attributes} class="flex flex-col gap-1">
      <input {...toggle.form.fields.id.as("hidden", entry.id)} />
      <input {...toggle.form.fields.enabled.as("hidden", entry.enabled ? "false" : "true")} />
      <Button type="submit" size="xs" variant="outline" disabled={toggle.form.pending > 0}>
        {entry.enabled ? "Turn off" : "Turn on"}<span class="sr-only"> {entry.id}</span>
      </Button>
      <FieldIssues issues={rootIssues(toggle.form.fields.allIssues())} />
    </form>
    <form {...remove.attributes} class="flex flex-col gap-1">
      <input {...remove.form.fields.id.as("hidden", entry.id)} />
      <Button type="submit" size="xs" variant="outline" disabled={remove.form.pending > 0}>
        Remove<span class="sr-only"> {entry.id}</span>
      </Button>
      <FieldIssues issues={rootIssues(remove.form.fields.allIssues())} />
    </form>
    <Button
      type="button"
      size="xs"
      variant="outline"
      onclick={(e) => deciders.open(entry, e.currentTarget)}
    >
      Edit<span class="sr-only"> {entry.id}</span>
    </Button>
  </div>
</li>
