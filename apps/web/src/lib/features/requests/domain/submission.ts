export type SubmitOutcome = "accepted" | "refused" | "failed";

type Watch = Readonly<{ reconnect: () => Promise<void> }>;

type SubmittedForm<W> = Readonly<{
  submit: () => Readonly<{ updates: (...watches: W[]) => Promise<boolean> }>;
}>;

type Stack<W> = Readonly<{
  /** Covers the page's own commands, so their outcome raises no "Content changed". */
  mutations: Readonly<{
    run: (
      key: string,
      mutation: () => Promise<boolean>,
      versions: () => undefined,
    ) => Promise<boolean>;
  }>;
  /** The open item streams. */
  watches: () => readonly W[];
}>;

async function sent(send: () => Promise<boolean>): Promise<SubmitOutcome> {
  try {
    return (await send()) ? "accepted" : "refused";
  } catch {
    return "failed";
  }
}

/**
 * Submits `form`, an answer or a message, as a command of the dialog stack; never rejects. The
 * response to an accepted submit reconnects the open streams. That to a refused one cannot, so they
 * are reconnected afterwards, without waiting for it.
 */
export async function submitWithStack<W extends Watch>(
  form: SubmittedForm<W>,
  { mutations, watches }: Stack<W>,
): Promise<SubmitOutcome> {
  const outcome = await sent(() =>
    mutations.run(
      "stack",
      () => form.submit().updates(...watches()),
      () => undefined,
    ),
  );
  if (outcome === "refused") {
    void Promise.allSettled(watches().map(async (watch) => watch.reconnect()));
  }
  return outcome;
}
