import { describe, expect, test } from "bun:test";
import {
  coveredForm,
  poolMutations,
  refreshBehind,
  submitPoolForm,
} from "../../../apps/web/src/lib/features/settings/hooks/pool-mutations.ts";

function view(version: string) {
  const reads = { count: 0 };
  const query = Object.assign(Promise.resolve({ version }), {
    refresh: async () => void reads.count++,
  });
  return { query, reads };
}

function formOf(saved: boolean) {
  const seen = { covered: false, resets: 0 };
  return {
    seen,
    form: {
      element: { isConnected: true, reset: () => void seen.resets++ },
      submit: async () => {
        seen.covered = poolMutations.covered("pools");
        return saved;
      },
    },
  };
}

describe("pool mutations", () => {
  test("a save runs covered and resets its form afterwards", async () => {
    const { form, seen } = formOf(true);
    expect(await submitPoolForm(form)).toBe(true);
    expect(seen).toEqual({ covered: true, resets: 1 });
  });

  test("a refused save keeps what was typed", async () => {
    const { form, seen } = formOf(false);
    expect(await submitPoolForm(form)).toBe(false);
    expect(seen.resets).toBe(0);
  });

  test("a view behind the live version is read again", async () => {
    const { query, reads } = view("e.1");
    await refreshBehind(query, "e.2");
    expect(reads.count).toBe(1);
  });

  test("a current view is not read again", async () => {
    const { query, reads } = view("e.2");
    await refreshBehind(query, "e.2");
    expect(reads.count).toBe(0);
  });

  test("nothing is read while a pool mutation runs", async () => {
    const { query, reads } = view("e.1");
    await poolMutations.run(
      "pools",
      () => refreshBehind(query, "e.2"),
      () => undefined,
    );
    expect(reads.count).toBe(0);
  });

  test("a failed read does not reject, the next version retries", async () => {
    const failing = Object.assign(Promise.reject<{ version: string }>(new Error("offline")), {
      refresh: async () => {},
    });
    expect(await refreshBehind(failing, "e.2")).toBeUndefined();
  });
});

test("a covered form is the same instance and reports an accepted save only", async () => {
  let saves = 0;
  const outcomes: boolean[] = [true, false];
  let submit = async (): Promise<void> => {};
  const instance = {
    enhance(callback: (form: Parameters<typeof submitPoolForm>[0]) => Promise<void>) {
      submit = () => callback(formOf(outcomes.shift() ?? false).form);
    },
  };
  expect(coveredForm(instance, { saved: () => saves++ })).toBe(instance);
  await submit();
  await submit();
  expect(saves).toBe(1);
});

test("a gone entry is not saved: no reset, no saved, and its message is reported", async () => {
  const { form, seen } = formOf(true);
  const gone = { ...form, result: { gone: "This model no longer exists." } };
  const calls: string[] = [];
  let submit = async (): Promise<void> => {};
  coveredForm(
    {
      enhance(callback: (f: Parameters<typeof submitPoolForm>[0]) => Promise<void>) {
        submit = () => callback(gone);
      },
    },
    { saved: () => calls.push("saved"), gone: (message) => calls.push(message) },
  );
  await submit();
  expect(seen.resets).toBe(0);
  expect(calls).toEqual(["This model no longer exists."]);
  expect(await submitPoolForm(gone)).toBe(false);
});

test("before runs ahead of the submission and may stop it", async () => {
  const calls: string[] = [];
  const answers = [true, false];
  let submit = async (): Promise<void> => {};
  coveredForm(
    {
      enhance(callback: (f: Parameters<typeof submitPoolForm>[0]) => Promise<void>) {
        const { form } = formOf(true);
        submit = () =>
          callback({
            ...form,
            submit: async () => {
              calls.push("submit");
              return true;
            },
          });
      },
    },
    {
      before: () => {
        calls.push("before");
        return answers.shift() ?? false;
      },
      saved: () => calls.push("saved"),
    },
  );
  await submit();
  await submit();
  expect(calls).toEqual(["before", "submit", "saved", "before"]);
});
