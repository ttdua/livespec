<script lang="ts">
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import { caretOffset, placeCaret, render, selectionOffsets, serialize } from "../editor-dom.ts";
  import type { ComposerHook } from "../hooks/use-composer.svelte.ts";
  import MentionPicker from "./MentionPicker.svelte";

  interface Props {
    projectId: string;
    composer: ComposerHook;
    /** Label of the thread being replied to. */
    replyLabel?: string | undefined;
  }

  let { projectId, composer, replyLabel }: Props = $props();

  let editor = $state<HTMLElement>();
  /** Where the caret goes the next time the editor is re-rendered from the composer's text. */
  let pendingCaret: number | undefined;
  const pickerId = $props.id();

  // The DOM is the source while the user types; it is rebuilt only when the text changed by other means.
  $effect(() => {
    const text = composer.text;
    if (editor === undefined || serialize(editor) === text) return;
    render(editor, text);
    if (pendingCaret !== undefined || document.activeElement === editor) {
      placeCaret(editor, pendingCaret ?? text.length);
    }
    pendingCaret = undefined;
  });

  function onInput(): void {
    if (editor === undefined) return;
    composer.edit(serialize(editor), caretOffset(editor));
  }

  function insertLineBreak(): void {
    if (editor === undefined) return;
    const { start, end } = selectionOffsets(editor);
    const text = composer.text;
    pendingCaret = start + 1;
    composer.edit(`${text.slice(0, start)}\n${text.slice(end)}`, start + 1);
  }

  function onKeydown(e: KeyboardEvent): void {
    if (editor === undefined || e.isComposing) return;
    const taken = composer.onKey(e.key, caretOffset(editor));
    if (taken.handled) {
      e.preventDefault();
      // Esc closes the picker only: keep it from reaching the dialog.
      e.stopPropagation();
      pendingCaret = taken.cursor;
      return;
    }
    if (e.key !== "Enter" || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    if (e.shiftKey) insertLineBreak();
    else editor.closest("form")?.requestSubmit();
  }
</script>

<form {...composer.form} class="relative flex flex-col gap-1 border-t p-3">
  <input {...composer.fields.projectId.as("hidden", projectId)} />
  <input {...composer.fields.text.as("hidden", composer.text)} />
  <input {...composer.fields.key.as("hidden", composer.key)} />
  {#if composer.reply !== undefined}
    <input
      {...composer.fields.thread.as(
        "hidden",
        `${composer.reply.thread.kind}:${composer.reply.thread.id}`,
      )}
    />
    <input {...composer.fields.replyTo.as("hidden", composer.reply.messageId)} />
  {/if}
  {#if composer.picker !== undefined}
    <MentionPicker
      picker={composer.picker}
      id={pickerId}
      onChoose={(item) => {
        pendingCaret = composer.choose(item);
        editor?.focus();
      }}
    />
  {/if}
  {#if composer.reply !== undefined}
    <div class="flex items-center gap-2 text-xs text-muted-foreground">
      <span>Replying in {replyLabel ?? composer.reply.thread.id}</span>
      <Button type="button" variant="ghost" size="xs" onclick={() => composer.setReply(undefined)}>
        Cancel reply
      </Button>
    </div>
  {/if}
  <div class="flex items-end gap-2">
    <div
      bind:this={editor}
      role="textbox"
      tabindex="0"
      contenteditable="true"
      aria-label="Message"
      aria-multiline="true"
      aria-controls={composer.picker === undefined ? undefined : pickerId}
      aria-activedescendant={composer.picker === undefined || composer.picker.items.length === 0
        ? undefined
        : `${pickerId}-${composer.picker.index}`}
      aria-autocomplete="list"
      class="border-input max-h-40 min-h-9 min-w-0 flex-1 overflow-y-auto rounded-lg border bg-transparent px-2.5 py-1.5 text-sm whitespace-pre-wrap outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
      oninput={onInput}
      onkeydown={onKeydown}
      onkeyup={(e) => {
        if (editor !== undefined && e.key.startsWith("Arrow")) composer.caret(caretOffset(editor));
      }}
      onclick={() => {
        if (editor !== undefined) composer.caret(caretOffset(editor));
      }}
    ></div>
    <Button type="submit" disabled={composer.pending}>Send</Button>
  </div>
  {#if composer.error !== undefined}
    <p role="alert" class="text-destructive text-xs">{composer.error}</p>
  {/if}
  {#if composer.notSaved}
    <p role="status" class="text-xs text-muted-foreground">draft not saved</p>
  {/if}
</form>
