<script lang="ts">
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import { REVIEWER_HINT, REVIEWER_LABEL } from "../domain/copy.ts";
  import { rootIssues } from "../domain/issues.ts";
  import { useReviewerIndependence } from "../hooks/use-reviewer-independence.svelte.ts";
  import FieldIssues from "./FieldIssues.svelte";

  const reviewer = useReviewerIndependence();
  const stored = $derived(await reviewer.settings);
  const fields = reviewer.fields;
  const on = $derived(stored.value.reviewerIndependence);
  const id = $props.id();
</script>

<form {...reviewer.form} class="flex max-w-md flex-col gap-1">
  <input {...fields.expectedVersion.as("hidden", stored.version)} />
  <input {...fields.reviewerIndependence.as("hidden", !on)} />
  <FieldIssues issues={rootIssues(fields.allIssues())} />
  <div class="flex items-center gap-3 text-sm">
    <span id="{id}-label">{REVIEWER_LABEL}</span>
    <Button
      type="submit"
      role="switch"
      aria-checked={on}
      aria-labelledby="{id}-label"
      aria-describedby="{id}-hint"
      size="xs"
      variant={on ? "default" : "outline"}
      disabled={reviewer.pending > 0}>{on ? "On" : "Off"}</Button
    >
  </div>
  <p id="{id}-hint" class="text-muted-foreground text-xs">{REVIEWER_HINT}</p>
</form>
