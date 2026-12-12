import { expect, test } from "bun:test";

const failing = () => Promise.reject(new Error("x"));

test("floating", () => {
  expect(failing()).rejects.toThrow("x");
  expect(Promise.resolve(1)).resolves.toBe(1);
});

test("handled", async () => {
  await expect(failing()).rejects.toThrow("x");
  await expect(Promise.resolve(1)).resolves.not.toBe(2);
  const pending = expect(failing()).rejects.toThrow("x");
  await pending;
  await Promise.all([expect(failing()).rejects.toThrow("x"), Promise.resolve()]);
  return expect(Promise.resolve(1)).resolves.toBe(1);
});

test("synchronous", () => {
  expect(1).toBe(1);
});
