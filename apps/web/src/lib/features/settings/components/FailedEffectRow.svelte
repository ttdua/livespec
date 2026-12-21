<script lang="ts">
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import type { FailedEffectRetryForm } from "../hooks/use-failed-effects.svelte.ts";
  import type { FailedEffectView } from "../settings.types.ts";

  interface Props {
    effect: FailedEffectView;
    form: FailedEffectRetryForm;
  }

  let { effect, form }: Props = $props();
</script>

<li class="flex items-start justify-between gap-3 rounded-lg border p-3 text-sm">
  <div class="flex min-w-0 flex-col gap-0.5">
    <span class="font-medium">{effect.kind}</span>
    <span class="text-muted-foreground">{effect.idempotencyKey}</span>
    <span class="break-words">{effect.lastError}</span>
    <time datetime={effect.failedAt} class="text-muted-foreground">{effect.failedAt}</time>
  </div>
  <form {...form}>
    <input {...form.fields.id.as("hidden", String(effect.id))} />
    <Button type="submit" size="xs" variant="outline" disabled={form.pending > 0}>Retry</Button>
  </form>
</li>
