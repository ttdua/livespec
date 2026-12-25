<script lang="ts">
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import { rootIssues } from "../domain/issues.ts";
  import type { Runtimes } from "../hooks/use-runtimes.svelte.ts";
  import type { WorkerRuntimeView } from "../settings.types.ts";
  import FieldIssues from "./FieldIssues.svelte";
  import RuntimeFields from "./RuntimeFields.svelte";

  interface Props {
    runtime: WorkerRuntimeView;
    runtimes: Runtimes;
    opening: string;
    saved: (opening: string) => void;
  }

  let { runtime, runtimes, opening, saved }: Props = $props();
  const form = $derived(runtimes.edit(runtime.id, opening, saved));
  const all = $derived(form.fields.allIssues());
</script>

<form {...form} class="preflight flex max-w-md flex-col gap-3 pt-2" aria-label="Edit {runtime.id}">
  <input {...form.fields.agentId.as("hidden", runtime.id)} />
  <FieldIssues issues={rootIssues(all)} />
  <RuntimeFields fields={form.fields} issues={all} values={runtime} />
  <div>
    <Button type="submit" size="sm" disabled={form.pending > 0}>
      Save<span class="sr-only"> {runtime.id}</span>
    </Button>
  </div>
</form>
