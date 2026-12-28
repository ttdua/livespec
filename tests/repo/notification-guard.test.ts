import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";
import { repoFiles, ROOT } from "./helpers.ts";
import { scanSource } from "./source-tokens.ts";

const SELF = "tests/repo/notification-guard.test.ts";
const BUILD_OUTPUT = /(^|\/)(build|dist|target|\.svelte-kit)\//;
const SOURCE_ROOTS = ["apps/web/src", "packages", "crates", "tests", "e2e"];

/** pi-acp's `Incoming` enum has a variant of the same name: its path and its declaration. */
const RUST_VARIANT = /\bIncoming::Notification\b|\bNotification \{ method: String\b/g;

const REFUSED: readonly (readonly [string, RegExp])[] = [
  ["osascript", /\bosascript\b/],
  ["notify-send", /\bnotify-send\b/],
  ["Notification", /\bNotification\b/],
  ["showNotification", /\bshowNotification\b/],
  ["notifications permission", /\bname["']?\s*:\s*(["'`])notifications\1/],
];

function withoutComments(source: string): string {
  const chars = source.split("");
  for (const { start, end } of scanSource(source).comments) chars.fill(" ", start, end);
  return chars.join("");
}

/** The names of the refused calls found in `source`, comments aside. */
function notificationCalls(source: string): string[] {
  const code = withoutComments(source).replace(RUST_VARIANT, " ");
  return REFUSED.filter(([, pattern]) => pattern.test(code)).map(([name]) => name);
}

describe("notification guard", () => {
  test("Notification call is refused", () => {
    for (const source of [
      'run("osascript", [])',
      'spawn("notify-send")',
      'new Notification("x")',
      "Notification.requestPermission()",
      "globalThis.Notification.permission",
      'new window.Notification("x")',
      "class Note extends Notification {}",
      'web_sys::Notification::new("x")',
      "web_sys::Notification::request_permission()",
      "class A extends\n  Notification {}",
      'registration.showNotification("x")',
      'navigator.permissions.query({ name: "notifications" })',
      'navigator.permissions.query({ "name": "notifications" })',
      'const g = "**/*.ts"; run("osascript");',
    ]) {
      expect(notificationCalls(source), source).not.toEqual([]);
    }
  });

  test("Similar words are accepted", () => {
    const source =
      '// osascript\nconst a: NotificationAdapters = {}; client.onNotification("x"); "notifications" in config;';
    expect(notificationCalls(source)).toEqual([]);
    expect(notificationCalls("Incoming::Notification { method }")).toEqual([]);
    expect(notificationCalls("enum Incoming {\n    Notification { method: String },\n}")).toEqual(
      [],
    );
  });

  test("Repository holds no notification call", async () => {
    const files = await repoFiles(SOURCE_ROOTS.map((root) => `${root}/**/*.{ts,svelte,rs}`));
    const found = await Promise.all(
      files
        .filter((path) => path !== SELF && !BUILD_OUTPUT.test(path))
        .map(async (path) =>
          notificationCalls(await Bun.file(resolve(ROOT, path)).text()).map(
            (call) => `${path}: ${call}`,
          ),
        ),
    );
    expect(found.flat()).toEqual([]);
  });
});
