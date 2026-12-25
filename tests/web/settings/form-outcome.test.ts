import { describe, expect, test } from "bun:test";
import { submitAndReset } from "../../../apps/web/src/lib/features/settings/hooks/form-outcome.ts";

function formOf({ accepted = true, gone = undefined as string | undefined, connected = true }) {
  const seen = { resets: 0, answers: [] as (string | undefined)[] };
  const form = {
    element: { isConnected: connected, reset: () => void seen.resets++ },
    submit: async () => accepted,
    result: { gone },
  };
  const answered = (answer: string | undefined) => void seen.answers.push(answer);
  return { form, seen, answered };
}

describe("submit and reset", () => {
  test("a stored change is reported and the form reset", async () => {
    const { form, seen, answered } = formOf({});
    expect(await submitAndReset(form, { answered })).toBe(true);
    expect(seen).toEqual({ resets: 1, answers: [undefined] });
  });

  test("a form that left the page is not reset", async () => {
    const { form, seen } = formOf({ connected: false });
    expect(await submitAndReset(form)).toBe(true);
    expect(seen.resets).toBe(0);
  });

  test("a gone entry is reported and the typed values stay", async () => {
    const { form, seen, answered } = formOf({ gone: "Gone." });
    expect(await submitAndReset(form, { answered })).toBe(false);
    expect(seen).toEqual({ resets: 0, answers: ["Gone."] });
  });

  test("a refused form reports nothing and keeps what was typed", async () => {
    const { form, seen, answered } = formOf({ accepted: false });
    expect(await submitAndReset(form, { answered })).toBe(false);
    expect(seen).toEqual({ resets: 0, answers: [] });
  });
});
