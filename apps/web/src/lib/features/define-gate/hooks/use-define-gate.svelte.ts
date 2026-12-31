import { useLiveRefresh } from "#lib/features/dialogs/index.ts";
import type { RequestDialogView, ShownContent } from "#lib/features/requests/domain.ts";
import type { RequestViewProps } from "#lib/features/requests/index.ts";
import { commentTargets, type DefineGateView } from "../domain.ts";
import { getDefineGate } from "../remote/define-gate.remote.ts";

export interface DefineGate {
  /** `undefined` until loaded; a failed refresh keeps the shown one. */
  readonly content: DefineGateView | undefined;
  /** The content of the shown request could not be read. */
  readonly failed: boolean;
  /** The targets of the shown items; `undefined` until loaded. */
  readonly targets: ReadonlySet<string> | undefined;
}

type DefineGateInput = Readonly<{
  /** The request as the frame shows it. */
  request: () => RequestDialogView;
  shown: () => RequestViewProps["shown"];
}>;

class DefineGateState implements DefineGate {
  readonly #request: () => RequestDialogView;
  readonly #query: ReturnType<typeof getDefineGate>;

  constructor({ request, shown }: DefineGateInput) {
    this.#request = request;
    const id = $derived(request().id);
    this.#query = $derived(getDefineGate(id));
    useLiveRefresh({
      subject: () => id,
      query: () => getDefineGate(id),
      latest: () => request().version,
      shown: () => this.content?.version,
    });
    const report = $derived(this.#report());
    $effect(() => shown().report(report));
  }

  get content(): DefineGateView | undefined {
    return this.#query.current;
  }

  get failed(): boolean {
    return this.#query.error !== undefined && this.content?.version !== this.#request().version;
  }

  get targets(): ReadonlySet<string> | undefined {
    const delta = this.content?.delta;
    if (delta === undefined) return undefined;
    return delta.kind === "shown" ? commentTargets(delta) : new Set();
  }

  #report(): ShownContent {
    if (this.failed) return { state: "failed" };
    const content = this.content;
    return content === undefined || content.version !== this.#request().version
      ? { state: "loading" }
      : { state: "shown", contentVersion: content.contentVersion };
  }
}

/**
 * The content of a Define gate, read again when the version of the shown request moves, and
 * reported to the frame.
 */
export function useDefineGate(input: DefineGateInput): DefineGate {
  return new DefineGateState(input);
}
