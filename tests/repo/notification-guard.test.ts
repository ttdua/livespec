import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";
import { commentRanges } from "./comment-ranges.ts";
import { repoFiles, ROOT } from "./helpers.ts";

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

function withoutComments(path: string, source: string): string {
  const chars = source.split("");
  for (const { start, end } of commentRanges(path, source)) chars.fill(" ", start, end);
  return chars.join("");
}

/** The names of the refused calls found in `source`, the text of the file `path`, comments aside. */
function notificationCalls(path: string, source: string): string[] {
  const code = withoutComments(path, source).replace(RUST_VARIANT, " ");
  return REFUSED.filter(([, pattern]) => pattern.test(code)).map(([name]) => name);
}

describe("notification guard", () => {
  test("Notification call is refused", () => {
    const typeScript = [
      'run("osascript", [])',
      'spawn("notify-send")',
      'new Notification("x")',
      "Notification.requestPermission()",
      "globalThis.Notification.permission",
      'new window.Notification("x")',
      "class Note extends Notification {}",
      "class A extends\n  Notification {}",
      'registration.showNotification("x")',
      'navigator.permissions.query({ name: "notifications" })',
      'navigator.permissions.query({ "name": "notifications" })',
      'const g = "**/*.ts"; run("osascript");',
    ].map((source) => ["a.ts", source] as const);
    const cases = [
      ...typeScript,
      ["a.rs", 'web_sys::Notification::new("x")'],
      ["a.rs", "web_sys::Notification::request_permission()"],
      ["a.svelte", '<a href=x>http://a</a> <b onclick={() => new Notification("x")}/>'],
      ["a.svelte", '<p>it\'s //</p> <b onclick={() => new Notification("x")}/>'],
      ["a.svelte", '<p>src/*</p> <b onclick={() => new Notification("x")}/>'],
      ["a.svelte", '<style>p::after { content: "osascript"; }</style>'],
      ["a.rs", 'let s = "a\n// b"; run("osascript");'],
      ["a.rs", 'let s = r#"say "hi" /* "#; run("osascript");'],
      ["a.rs", 'let u = "http://a"; run("osascript");'],
      ["a.rs", 'let c = \'"\'; let u = "//"; run("osascript");'],
    ] as const;
    expect(cases.filter(([path, source]) => notificationCalls(path, source).length === 0)).toEqual(
      [],
    );
    expect(() => notificationCalls("a.svelte", "<b {")).toThrow("a.svelte does not parse");
  });

  test("Similar words are accepted", () => {
    const cases = [
      [
        "a.ts",
        '// osascript\nconst a: NotificationAdapters = {}; client.onNotification("x"); "notifications" in config;',
      ],
      ["a.rs", "Incoming::Notification { method }"],
      ["a.rs", "enum Incoming {\n    Notification { method: String },\n}"],
      ["a.svelte", "<!-- osascript, new Notification() -->\n<p>ok</p>"],
      ["a.svelte", '<script lang="ts">\n  // osascript\n  /* notify-send */\n</script>'],
      ["a.svelte", "<p>{/* new Notification() */ 1}</p>"],
      ["a.svelte", "<style>\n  /* osascript */\n  p { color: red; }\n</style>"],
      ["a.svelte", "\uFEFF<!-- osascript -->"],
      ["a.rs", "// osascript"],
      ["a.rs", "/* a /* b */ osascript */"],
      ["a.rs", "fn f(a: &'static str) {} // osascript"],
    ] as const;
    expect(cases.filter(([path, source]) => notificationCalls(path, source).length > 0)).toEqual(
      [],
    );
  });

  test("Repository holds no notification call", async () => {
    const files = await repoFiles(SOURCE_ROOTS.map((root) => `${root}/**/*.{ts,svelte,rs}`));
    const found = await Promise.all(
      files
        .filter((path) => path !== SELF && !BUILD_OUTPUT.test(path))
        .map(async (path) =>
          notificationCalls(path, await Bun.file(resolve(ROOT, path)).text()).map(
            (call) => `${path}: ${call}`,
          ),
        ),
    );
    expect(found.flat()).toEqual([]);
  });
});
