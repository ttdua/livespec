import { describe, expect, test } from "bun:test";
import { patchConfigText, readConfigText, safePatch } from "./file-text.ts";

function okText(result: ReturnType<typeof patchConfigText>): string {
  if (!result.ok) throw new Error("expected ok");
  return result.value;
}

describe("patchConfigText", () => {
  test("Comments and unknown keys survive a write", () => {
    const input = '# my settings\n[telemetry]\ndsn = "https://a@e.example/1"\n\n[future]\nx = 1\n';
    const out = okText(patchConfigText(input, { telemetry: { dsn: "https://b@e.example/1" } }));
    expect(out).toContain("# my settings");
    expect(out).toContain("https://b@e.example/1");
    expect(out).toContain("[future]\nx = 1");
  });

  test("Invalid write is refused", () => {
    const result = patchConfigText("", { telemetry: { traces_sample_rate: 2 } });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error[0]?.path).toBe("telemetry.traces_sample_rate");
  });

  test("Removing a key", () => {
    const out = okText(patchConfigText('[log]\nlevel = "warn"\n', { log: { level: null } }));
    const read = readConfigText(out);
    expect(read.ok).toBe(true);
    if (read.ok) expect(read.value.log?.level).toBeUndefined();
    expect(out).not.toContain("level");
  });

  test("Malformed file is not overwritten", () => {
    const result = patchConfigText("a = ", { log: { level: "debug" } });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error[0]?.source).toBe("config.toml");
  });

  test("A new section is added to an empty text", () => {
    const out = okText(patchConfigText("", { log: { level: "debug" } }));
    const read = readConfigText(out);
    expect(read.ok && read.value).toEqual({ log: { level: "debug" } });
  });

  test("Unknown patch keys are refused", () => {
    for (const patch of [{ server: { browser: "x" } }, JSON.parse('{"future":{"x":1}}')]) {
      const result = patchConfigText("", patch);
      expect(result.ok).toBe(false);
    }
  });
});

describe("empty unknown section", () => {
  test("is refused naming the section", () => {
    const result = patchConfigText("", JSON.parse('{"future":{}}'));
    expect(result.ok).toBe(false);
    if (!result.ok)
      expect(result.error).toEqual([
        { source: "config.toml", path: "future", message: "is not a known setting" },
      ]);
  });
});

describe("safePatch", () => {
  test("A throwing patch library never leaks its message", () => {
    const secret = "https://k@e/1";
    const result = safePatch("", {}, () => {
      throw new Error(`bad ${secret}`);
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toEqual([{ source: "config.toml", path: "", message: "invalid TOML" }]);
      expect(JSON.stringify(result.error)).not.toContain(secret);
    }
  });
});
