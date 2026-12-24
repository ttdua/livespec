<script lang="ts">
  import { untrack } from "svelte";
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import { checkText, commandLine, formatTime } from "../domain/format.ts";
  import { rootIssues } from "../domain/issues.ts";
  import { useRuntimeEditor } from "../hooks/use-runtime-editor.svelte.ts";
  import type { Runtimes } from "../hooks/use-runtimes.svelte.ts";
  import type { WorkerRuntimeView } from "../settings.types.ts";
  import FieldIssues from "./FieldIssues.svelte";
  import RuntimeEditForm from "./RuntimeEditForm.svelte";

  interface Props {
    runtime: WorkerRuntimeView;
    runtimes: Runtimes;
  }

  let { runtime, runtimes }: Props = $props();
  const id = $derived(runtime.id);
  const check = $derived(runtimes.check(id));
  const toggle = $derived(runtimes.toggle(id));
  const offered = $derived(runtime.models.filter((model) => model.available).length);
  const editor = useRuntimeEditor(
    untrack(() => runtimes),
    () => id,
  );
</script>

<li class="flex flex-col gap-2 rounded-lg border p-3" aria-label={id}>
  <div class="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm">
    <strong>{id}</strong>
    <code>{commandLine(runtime)}</code>
    <span>Delivery: {runtime.skillDelivery}</span>
    <span>Limit: {runtime.sessionLimit}</span>
    <span>{runtime.enabled ? "On" : "Off"}</span>
  </div>
  <p role="status" class="text-xs whitespace-pre-line">
    {checkText(runtime.lastCheck, offered)}
    {#if runtime.lastCheck !== null}
      <span class="text-muted-foreground">· {formatTime(runtime.lastCheck.at)}</span>
    {/if}
  </p>
  <div class="flex flex-wrap items-start gap-3">
    <form {...check}>
      <input {...check.fields.agentId.as("hidden", id)} />
      <Button type="submit" size="xs" variant="outline" disabled={check.pending > 0}>
        {check.pending > 0 ? "Checking…" : "Check"}<span class="sr-only"> {id}</span>
      </Button>
      <FieldIssues issues={rootIssues(check.fields.allIssues())} />
    </form>
    <form {...toggle}>
      <input {...toggle.fields.agentId.as("hidden", id)} />
      <input {...toggle.fields.enabled.as("hidden", runtime.enabled ? "false" : "true")} />
      <Button type="submit" size="xs" variant="outline" disabled={toggle.pending > 0}>
        {runtime.enabled ? "Turn off" : "Turn on"}<span class="sr-only"> {id}</span>
      </Button>
      <FieldIssues issues={rootIssues(toggle.fields.allIssues())} />
    </form>
  </div>
  <details {@attach editor.holder} ontoggle={(e) => editor.toggle(e.currentTarget.open)}>
    <summary class="cursor-pointer text-xs underline">Edit {id}</summary>
    {#if editor.opening !== null}
      {#key editor.opening}
        <div {@attach editor.restore}>
          <RuntimeEditForm {runtime} {runtimes} opening={editor.opening} saved={editor.saved} />
        </div>
      {/key}
    {/if}
  </details>
</li>
