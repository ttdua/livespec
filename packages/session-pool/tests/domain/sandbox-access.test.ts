import { describe, expect, test } from "bun:test";
import { profileFor } from "../../src/domain/profiles.ts";

const accessOf = (command: string, args: readonly string[], modelId = "openai/gpt-6") =>
  profileFor({ command, args }).sandboxAccess(modelId);

const CLAUDE_MODEL = "claude-code/claude-haiku-4-5";

describe("sandbox access of an agent profile", () => {
  test("pi writes its state and reads the shared skills", () => {
    expect(accessOf("pi-acp", [])).toEqual({
      write: ["~/.pi", "~/.cache/pi"],
      writeFiles: [],
      read: ["~/.agents"],
      keychain: false,
    });
  });

  test("pig has its own state folder", () => {
    expect(accessOf("pi-acp", ["--runtime", "pig"])).toEqual({
      write: ["~/.pig", "~/.cache/pi"],
      writeFiles: [],
      read: ["~/.agents"],
      keychain: false,
    });
  });

  test.each([
    ["~/.pi", []],
    ["~/.pig", ["--runtime", "pig"]],
  ])("a claude-code model adds Claude's state and the keychain to %s", (state, args) => {
    expect(accessOf("pi-acp", args, CLAUDE_MODEL)).toEqual({
      write: [state, "~/.cache/pi", "~/.claude"],
      writeFiles: ["~/.claude.json"],
      read: ["~/.agents"],
      keychain: true,
    });
  });

  test("claude also writes the npm folder, because npx starts it", () => {
    expect(accessOf("claude-agent-acp", [])).toEqual({
      write: ["~/.claude", "~/.npm"],
      writeFiles: ["~/.claude.json"],
      read: [],
      keychain: true,
    });
  });

  test("opencode writes its four folders", () => {
    expect(accessOf("opencode", ["acp"], CLAUDE_MODEL)).toEqual({
      write: [
        "~/.config/opencode",
        "~/.local/share/opencode",
        "~/.local/state/opencode",
        "~/.cache/opencode",
      ],
      writeFiles: [],
      read: [],
      keychain: false,
    });
  });

  test("an unknown agent gets nothing", () => {
    expect(accessOf("goose", ["acp"], CLAUDE_MODEL)).toEqual({
      write: [],
      writeFiles: [],
      read: [],
      keychain: false,
    });
  });
});
