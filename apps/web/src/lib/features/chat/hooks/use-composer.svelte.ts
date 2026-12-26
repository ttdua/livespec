import { useDialogDraft } from "#lib/features/dialogs/index.ts";
import type { DialogRef } from "#lib/features/dialogs/domain.ts";
import { referenceOf } from "#lib/features/references/domain.ts";
import {
  COMPOSER_ERRORS,
  composerError,
  draftAction,
  isEmptyDraft,
  editedDraft,
  insertChip,
  prefilledDraft,
  removeChipBefore,
  type ComposerDraft,
} from "../domain/composer.ts";
import {
  forgeItems,
  FORGE_NOT_CONNECTED,
  FORGE_UNAVAILABLE,
  refItems,
  type PickerItem,
} from "../domain/picker-items.ts";
import { pickerReducer, type PickerKey } from "../domain/picker.ts";
import { detectTrigger, type Trigger } from "../domain/triggers.ts";
import { searchForge, searchRefs, sendMessage, watchChat } from "../remote/chat.remote.ts";
import { composerDraftSchema } from "../schemas/chat.schema.ts";
import { chatMutations } from "./chat-mutations.ts";
import type { ChatPages } from "./use-chat-pages.svelte.ts";

type HitsQuery =
  | { readonly kind: "refs"; readonly query: ReturnType<typeof searchRefs> }
  | { readonly kind: "forge"; readonly query: ReturnType<typeof searchForge> };

export type Thread = { readonly kind: "change" | "shaping"; readonly id: string };
export type ReplyTarget = { readonly messageId: string; readonly thread: Thread };

/** The dialog below the chat: its ref, title and item version (if its kind has one) once loaded, `"loading"` before, `undefined` when none. */
export type BelowDialog =
  | { readonly ref: DialogRef; readonly title: string; readonly itemVersion?: number }
  | "loading"
  | undefined;

export type PickerView = {
  readonly trigger: Trigger;
  readonly index: number;
  readonly loading: boolean;
  readonly items: readonly PickerItem[];
  /** `Forge not connected` or `Forge unavailable` for a `#` picker without a readable forge. */
  readonly message: string | undefined;
};

export type KeyResult = { readonly handled: boolean; readonly cursor?: number };

export interface ComposerHook {
  readonly text: string;
  /** The reason the text cannot be sent once the user tried, or why the send failed. */
  readonly error: string | undefined;
  /** The draft could not be saved; the text stays. */
  readonly notSaved: boolean;
  readonly pending: boolean;
  readonly picker: PickerView | undefined;
  readonly reply: ReplyTarget | undefined;
  /** The `sendMessage` form to spread on the `<form>`. */
  readonly form: ReturnType<typeof sendMessage.enhance>;
  readonly key: string;
  readonly fields: typeof sendMessage.fields;
  /** An edit of the text; `cursor` is where the caret is after it. */
  edit(text: string, cursor: number): void;
  /** The caret moved without an edit. */
  caret(cursor: number): void;
  /** A key the picker or a chip takes before the browser does. */
  onKey(key: string, cursor: number): KeyResult;
  /** Chooses `item`; returns the caret offset after the chip. */
  choose(item: PickerItem): number | undefined;
  setReply(target: ReplyTarget | undefined): void;
}

const newKey = (): string => crypto.randomUUID();

const PICKER_KEYS: ReadonlySet<string> = new Set([
  "ArrowUp",
  "ArrowDown",
  "Enter",
  "Tab",
  "Escape",
]);
const isPickerKey = (key: string): key is PickerKey => PICKER_KEYS.has(key);

class ComposerState implements ComposerHook {
  readonly #projectId: () => string;
  readonly #below: () => BelowDialog;
  readonly #pages: ChatPages;
  readonly #draft: ReturnType<typeof useDialogDraft<ComposerDraft>>;
  /** What is being composed; set at once, saved by the draft's debounce (and not at all while only a prefill). */
  #local = $state<ComposerDraft | undefined>();
  #trigger = $state<Trigger | undefined>();
  #index = $state(0);
  #closed = $state(false);
  #attempted = $state(false);
  #failure = $state<string | undefined>();
  #pending = $state(false);
  #reply = $state<ReplyTarget | undefined>();
  #fresh = newKey();
  #prefilled = false;
  /** The query of the open picker, derived so one proxy lives while it is shown: a proxy nobody holds is collected and its cache entry evicted. */
  readonly #hits: HitsQuery | undefined;

  constructor(projectId: () => string, below: () => BelowDialog, pages: ChatPages) {
    this.#projectId = projectId;
    this.#below = below;
    this.#pages = pages;
    this.#draft = useDialogDraft(() => `chat:${projectId()}`, composerDraftSchema);
    this.#hits = $derived.by(() => {
      const trigger = this.#trigger;
      if (trigger === undefined || this.#closed) return undefined;
      const args = { projectId: this.#projectId(), text: trigger.query };
      return trigger.char === "@"
        ? { kind: "refs" as const, query: searchRefs(args) }
        : { kind: "forge" as const, query: searchForge(args) };
    });
    $effect(() => this.#prefill());
  }

  /** Fills an empty composer once, with a chip of the dialog below; it is not saved until edited. */
  #prefill(): void {
    if (this.#prefilled || !this.#draft.ready) return;
    const below = this.#below();
    if (below === "loading") return;
    this.#prefilled = true;
    const stored = this.#draft.value;
    if (stored !== undefined && !isEmptyDraft(stored)) return;
    const reference = below === undefined ? undefined : referenceOf(below.ref, below.itemVersion);
    if (below === undefined || reference === undefined) return;
    this.#local = prefilledDraft(below.title, reference, stored?.key ?? this.#fresh);
  }

  get #current(): ComposerDraft {
    return this.#local ?? this.#draft.value ?? { text: "", key: this.#fresh };
  }

  get text(): string {
    return this.#current.text;
  }

  get key(): string {
    return this.#current.key;
  }

  get notSaved(): boolean {
    return this.#draft.saveFailed;
  }

  get pending(): boolean {
    return this.#pending;
  }

  get reply(): ReplyTarget | undefined {
    return this.#reply;
  }

  get fields(): typeof sendMessage.fields {
    return sendMessage.fields;
  }

  get error(): string | undefined {
    if (this.#failure !== undefined) return this.#failure;
    if (!this.#attempted) return undefined;
    const error = composerError(this.text);
    return error === undefined ? undefined : COMPOSER_ERRORS[error];
  }

  get picker(): PickerView | undefined {
    const trigger = this.#trigger;
    if (trigger === undefined || this.#closed) return undefined;
    return { trigger, index: this.#index, ...this.#search() };
  }

  /** The search of the open picker; its query is held in `#hits`, see the constructor. */
  #search(): Pick<PickerView, "loading" | "items" | "message"> {
    const found = this.#hits;
    if (found?.kind === "refs") {
      const { query } = found;
      return { loading: !query.ready, items: refItems(query.current ?? []), message: undefined };
    }
    const result = found?.query.current;
    if (result === undefined) return { loading: true, items: [], message: undefined };
    if (!result.ok) {
      const message = result.reason === "unavailable" ? FORGE_UNAVAILABLE : FORGE_NOT_CONNECTED;
      return { loading: false, items: [], message };
    }
    return { loading: false, items: forgeItems(result.items), message: undefined };
  }

  get form(): ReturnType<typeof sendMessage.enhance> {
    return sendMessage.enhance(async (form) => {
      this.#attempted = true;
      if (composerError(this.text) !== undefined || this.#pending) return;
      const projectId = this.#projectId();
      this.#pending = true;
      this.#failure = undefined;
      const named = this.#pages.newestPages();
      try {
        const sentText = this.text;
        const sent = await chatMutations.run(
          projectId,
          () => form.submit().updates(...this.#pages.queriesOf(named), watchChat(projectId)),
          () => watchChat(projectId).current,
        );
        if (sent) this.#sent(sentText);
        else this.#failure = form.fields.text.issues()?.[0]?.message ?? "The message was not sent";
      } catch (cause) {
        this.#failure = cause instanceof Error ? cause.message : "The message was not sent";
      } finally {
        this.#pending = false;
        await this.#pages.settleSend(named);
      }
    });
  }

  /** The message is stored: reset the composer unless the user already typed something else. */
  #sent(sentText: string): void {
    this.#attempted = false;
    this.#reply = undefined;
    if (this.text !== sentText) return;
    this.#local = undefined;
    this.#trigger = undefined;
    this.#fresh = newKey();
    void this.#clear();
  }

  edit = (text: string, cursor: number): void => {
    const draft = editedDraft(this.#current, text, newKey());
    this.#failure = undefined;
    this.#local = draft;
    const action = draftAction(draft, this.#draft.value !== undefined);
    if (action === "save") this.#draft.set(draft);
    else if (action === "clear") void this.#clear();
    this.#openTrigger(text, cursor);
  };

  /** A failed clear leaves the old draft stored; the text on screen stays right, so nothing is shown. */
  async #clear(): Promise<void> {
    try {
      await this.#draft.clear();
    } catch {
      // The next edit saves or clears again.
    }
  }

  caret = (cursor: number): void => this.#openTrigger(this.text, cursor);

  #openTrigger(text: string, cursor: number): void {
    const trigger = detectTrigger(text, cursor);
    if (trigger?.char !== this.#trigger?.char || trigger?.start !== this.#trigger?.start) {
      this.#index = 0;
      this.#closed = false;
    }
    this.#trigger = trigger;
  }

  onKey = (key: string, cursor: number): KeyResult => {
    const picker = this.picker;
    if (picker !== undefined && isPickerKey(key)) {
      const step = pickerReducer(
        { open: true, index: picker.index, count: picker.items.length },
        key,
      );
      this.#index = step.state.index;
      if (step.action === "close") this.#closed = true;
      const item = picker.items[step.state.index];
      if (step.action === "choose" && item !== undefined) {
        const at = this.choose(item);
        return at === undefined ? { handled: true } : { handled: true, cursor: at };
      }
      // An open picker keeps the arrows and `Esc`; `Enter` and `Tab` with no result fall through.
      return { handled: key !== "Enter" && key !== "Tab" };
    }
    if (key === "Backspace") {
      const edit = removeChipBefore(this.text, cursor);
      if (edit === undefined) return { handled: false };
      this.edit(edit.text, edit.cursor);
      return { handled: true, cursor: edit.cursor };
    }
    return { handled: false };
  };

  choose = (item: PickerItem): number | undefined => {
    const trigger = this.#trigger;
    if (trigger === undefined) return undefined;
    const edit = insertChip(this.text, trigger, item.chipLabel, item.reference);
    this.edit(edit.text, edit.cursor);
    this.#trigger = undefined;
    return edit.cursor;
  };

  setReply = (target: ReplyTarget | undefined): void => {
    this.#reply = target;
  };
}

/** The composer of a chat; a send refreshes the newest loaded page of `pages`. */
export function useComposer(
  projectId: () => string,
  below: () => BelowDialog,
  pages: ChatPages,
): ComposerHook {
  return new ComposerState(projectId, below, pages);
}
