<script lang="ts">
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import type { RowForm } from "../hooks/use-price-forms.svelte.ts";

  interface Props {
    row: RowForm;
  }

  let { row }: Props = $props();
</script>

<form {...row.form}>
  <input {...row.id} />
  <Button type="submit" size="xs" variant="outline">Remove</Button>
</form>
