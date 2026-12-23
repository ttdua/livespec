<script lang="ts">
  import { rowMark, type Outcome } from "../domain.ts";

  interface Props {
    id: string;
    title: string;
    outcome: Outcome | undefined;
    expanded: boolean;
    /** Id of what the button expands. */
    controls: string;
    onToggle: () => void;
  }

  let { id, title, outcome, expanded, controls, onToggle }: Props = $props();
</script>

<button
  {id}
  type="button"
  class="inline-flex items-center gap-2 rounded-md px-1 py-0.5 text-left font-medium hover:bg-muted"
  aria-expanded={expanded}
  aria-controls={expanded ? controls : undefined}
  onclick={onToggle}
>
  <span aria-hidden="true" class="w-3 shrink-0 text-center text-muted-foreground">
    {rowMark(outcome)}
  </span>
  {title}
</button>
