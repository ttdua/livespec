import { isRecord } from "@livespec/contracts";
export type KeyboardEventLike = Pick<
  KeyboardEvent,
  "key" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey" | "target"
>;

export interface KeySpec {
  readonly key: string;
  readonly ctrl: boolean;
  readonly meta: boolean;
  readonly alt: boolean;
  readonly shift: boolean;
}

export const GLOBAL_SCOPE = "global";

const KEY_ALIASES: Readonly<Record<string, string>> = { esc: "escape" };

/** Parses `"r"`, `"mod+k"`, `"shift+?"`; `mod` is Meta on macOS and Ctrl elsewhere. */
export function parseKeySpec(spec: string, isMac: boolean): KeySpec {
  const parts = spec.toLowerCase().split("+");
  const raw = parts.pop() ?? "";
  if (raw === "" && !spec.endsWith("++")) throw new Error(`Invalid key spec: ${spec}`);
  const key = raw === "" ? "+" : (KEY_ALIASES[raw] ?? raw);
  const mods = new Set(parts);
  const mod = mods.has("mod");
  return {
    key,
    ctrl: mods.has("ctrl") || (mod && !isMac),
    meta: mods.has("meta") || (mod && isMac),
    alt: mods.has("alt"),
    shift: mods.has("shift"),
  };
}

export function matches(spec: KeySpec, e: KeyboardEventLike): boolean {
  return (
    e.key.toLowerCase() === spec.key &&
    e.ctrlKey === spec.ctrl &&
    e.metaKey === spec.meta &&
    e.altKey === spec.alt &&
    e.shiftKey === spec.shift
  );
}

const NON_TEXT_INPUT_TYPES = new Set([
  "button",
  "checkbox",
  "color",
  "file",
  "image",
  "radio",
  "range",
  "reset",
  "submit",
]);

export function isTextTarget(t: EventTarget | null): boolean {
  if (t === null) return false;
  if (!isRecord(t)) return false;
  if (t.isContentEditable === true) return true;
  if (t.tagName === "TEXTAREA") return true;
  const type = typeof t.type === "string" ? t.type : "text";
  return t.tagName === "INPUT" && !NON_TEXT_INPUT_TYPES.has(type.toLowerCase());
}

interface Binding {
  readonly scope: string;
  readonly spec: KeySpec;
  readonly id: string;
  readonly run: () => void;
}

function bindingId(spec: KeySpec): string {
  return `${spec.ctrl ? "c" : ""}${spec.meta ? "m" : ""}${spec.alt ? "a" : ""}${spec.shift ? "s" : ""}:${spec.key}`;
}

/** Scoped key bindings; only `global` and the top scope are active. */
export class ShortcutTable {
  readonly #isMac: boolean;
  readonly #bindings = new Set<Binding>();

  constructor(isMac: boolean) {
    this.#isMac = isMac;
  }

  add(scope: string, spec: string, run: () => void): () => void {
    const parsed = parseKeySpec(spec, this.#isMac);
    const id = bindingId(parsed);
    for (const b of this.#bindings) {
      if (b.scope === scope && b.id === id) {
        throw new Error(`Shortcut "${spec}" is already bound in scope "${scope}"`);
      }
    }
    const binding: Binding = { scope, spec: parsed, id, run };
    this.#bindings.add(binding);
    return () => {
      this.#bindings.delete(binding);
    };
  }

  /** The top scope when it has at least one binding, else `undefined`: the readiness mark for it. */
  activeScopeMark(topScope: string | null): string | undefined {
    if (topScope === null) return undefined;
    for (const b of this.#bindings) if (b.scope === topScope) return topScope;
    return undefined;
  }

  /** Runs the first matching active binding (top scope before global); returns whether one ran. */
  dispatch(e: KeyboardEventLike, topScope: string | null): boolean {
    const inText = isTextTarget(e.target);
    const scopes = topScope === null ? [GLOBAL_SCOPE] : [topScope, GLOBAL_SCOPE];
    for (const scope of scopes) {
      for (const b of this.#bindings) {
        if (b.scope !== scope || !matches(b.spec, e)) continue;
        if (inText && !b.spec.ctrl && !b.spec.meta && b.spec.key !== "escape") continue;
        b.run();
        return true;
      }
    }
    return false;
  }
}
