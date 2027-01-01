<script lang="ts">
  import { plainText } from "#lib/features/references/domain.ts";
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import { Textarea } from "#lib/shared/components/ui/textarea/index.ts";
  import type { AnswerDraftHook } from "../requests.types.ts";
  import { useComments } from "../hooks/use-comments.svelte.ts";

  interface Props {
    target: string;
    /** What a person reads for the item. */
    label: string;
    draft: AnswerDraftHook;
    /** An answer is on its way. */
    locked: boolean;
    /** The request takes no more comments, so only the earlier ones are shown. */
    closed?: boolean;
    /** The user's comments on this item in earlier rounds. */
    earlier: readonly Readonly<{ round: number; text: string }>[];
  }

  let { target, label, draft, locked, closed = false, earlier }: Props = $props();
  const comments = useComments({ draft: () => draft, locked: () => locked });
  const name = $derived(`Comment on ${plainText(label)}`);
</script>

<div class="flex flex-col items-start gap-1 text-sm">
  {#if earlier.length > 0}
    <ul aria-label="Earlier comments on {plainText(label)}" class="text-xs text-muted-foreground">
      {#each earlier as comment, i (i)}
        <li class="break-words">Round {comment.round}: {plainText(comment.text)}</li>
      {/each}
    </ul>
  {/if}
  {#if !closed && comments.isOpen(target)}
    <form class="w-full" onsubmit={(event) => event.preventDefault()}>
      <Textarea
        aria-label={name}
        class="min-h-10"
        readonly={locked}
        value={comments.text(target)}
        oninput={(e) => comments.write({ target, label, text: e.currentTarget.value })}
        onblur={() => comments.left(target)}
        {@attach comments.focused(target)}
      />
    </form>
  {:else if !closed}
    <Button variant="ghost" size="xs" disabled={locked} onclick={() => comments.open(target)}>
      {name}
    </Button>
  {/if}
</div>
