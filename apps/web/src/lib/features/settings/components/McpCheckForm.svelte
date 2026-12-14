<script lang="ts">
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import { rootIssues } from "../domain/issues.ts";
  import type { ServerCheckForm } from "../hooks/use-mcp-library.svelte.ts";
  import FieldIssues from "./FieldIssues.svelte";

  interface Props {
    form: ServerCheckForm;
    name: string;
  }

  let { form, name }: Props = $props();
</script>

<form {...form}>
  <input {...form.fields.name.as("hidden", name)} />
  <Button type="submit" size="xs" variant="outline" disabled={form.pending > 0}>
    {form.pending > 0 ? "Checking…" : "Check"}<span class="sr-only"> {name}</span>
  </Button>
  <FieldIssues issues={rootIssues(form.fields.allIssues())} />
</form>
