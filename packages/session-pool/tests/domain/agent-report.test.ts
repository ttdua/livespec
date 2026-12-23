import { describe, expect, test } from "bun:test";
import { scrubText } from "@livespec/telemetry";
import { agentReport } from "../../src/domain/agent-report.ts";

const F = "```";
const T = "~~~";
const GHP = `ghp_${"a".repeat(36)}`;

const filtered = (message: string, secrets: readonly string[] = []) =>
  agentReport(message, { secrets, scrub: scrubText });
const report = (message: string, secrets: readonly string[] = []) =>
  filtered(message, secrets).report;

describe("agentReport", () => {
  test("Fenced code is removed", () => {
    const message = `It fails:\n${F}sh\nERROR 42\n${F}\nTrying again.\n${T}\nERROR 43`;
    expect(filtered(message)).toEqual({
      report: { text: "It fails: Trying again.", cut: false },
      fenceOpen: true,
    });
  });

  test("Token word before a fence", () => {
    const text = report(`Invalid token\n${F}\nERROR 42\n${F}\nTrying again.`)?.text;
    expect(text?.endsWith("again.")).toBe(true);
    expect(text).not.toContain("ERROR 42");
  });

  test("Known secrets are masked", () => {
    const text = report("Used s3cret and h3ader.", ["s3cret", "h3ader"])?.text;
    expect(text).toBe("Used *** and ***.");
  });

  test("Token formats are masked", () => {
    const text = report(`Sent ${GHP} and Bearer abc.def today.`)?.text;
    expect(text).toContain("today.");
    expect(text).not.toContain("ghp_");
    expect(text).not.toContain("abc.def");
  });

  test("Part of a secret at the end", () => {
    expect(report("The key is s3cret-", ["s3cret-value"])?.text).toBe("The key is");
  });

  test("Part of a secret at the end before trailing blank lines", () => {
    expect(report("The key is s3cret-\n\n", ["s3cret-value"])?.text).toBe("The key is");
  });

  test("Part of a secret at the start", () => {
    expect(report("-value is the key", ["s3cret-value"])?.text).toBe("is the key");
  });

  test("Part of a secret at the start after leading blank lines", () => {
    expect(report("\n\n-value is the key", ["s3cret-value"])?.text).toBe("is the key");
  });

  test("the longest part among the secrets is removed", () => {
    expect(report("The key is abcdefgh", ["efghijkl", "abcdefghij"])?.text).toBe("The key is");
  });

  test("Three characters are no part", () => {
    expect(report("ends with s3c", ["s3cret-value"])?.text).toBe("ends with s3c");
  });

  test.each([["ghp_abcdefghij1klmnopqrstuvwxyz234567"], ["ghp_abcdefghijklmnopqrst1uvwxyz234567"]])(
    "Short secret does not hide a token: %s",
    (token) => {
      expect(report(`Push used ${token}`, ["1"])?.text).toBe("Push used ***");
    },
  );

  test("a token beside fence marks is found without them", () => {
    const token = "ghp_abcdefghij1klmnopqrstuvwxyz234567";
    expect(report(`Use \`${token}\` now`, ["1"])?.text).toBe("Use `***` now");
  });

  test.each([
    ["er", "sent Bearer abc.def ok"],
    ["en", "sent token abc.def ok"],
    ["en", "sent token\nabc.def ok"],
    ["en", "sent token\r\nabc.def ok"],
    ["en", "sent token `abc.def` ok"],
  ])("a short secret %j does not hide a two-word token: %j", (secret, message) => {
    const text = report(message, [secret])?.text;
    expect(text?.endsWith("ok")).toBe(true);
    expect(text).not.toContain("abc.def");
  });

  test("a token word before a fence leaves the block removed", () => {
    const text = report(`Invalid token\n${F}\nERROR 42\n${F}\nTrying again.`, ["en"])?.text;
    expect(text?.endsWith("again.")).toBe(true);
    expect(text).not.toContain("ERROR 42");
  });

  test("a word hidden after a keyword stays elsewhere", () => {
    const text = report("the token is expired and this is it")?.text;
    expect(text?.endsWith("this is it")).toBe(true);
  });

  test("a secret of several lines is masked in a CRLF message", () => {
    expect(report("key:\r\nline-one\r\nline-two", ["line-one\nline-two"])?.text).toBe("key: ***");
  });

  test("a value after a quoted line break is hidden", () => {
    const text = report("sent Bearer\n> abc.def ok")?.text;
    expect(text?.endsWith("ok")).toBe(true);
    expect(text).not.toContain("abc.def");
  });

  test("a quoted block after a token word still closes", () => {
    const message = `Invalid token\n> ${F}\n> ERROR 42\n> ${F}\nTrying again.`;
    const result = filtered(message, ["en"]);
    expect(result.fenceOpen).toBe(false);
    expect(result.report?.text.endsWith("again.")).toBe(true);
    expect(result.report?.text).not.toContain("ERROR 42");
  });

  test.each([["~"], ["~~"]])("a value holding %j is hidden whole", (tildes) => {
    const text = report(`sent Bearer abc8Q${tildes}def.ghi ok`, ["er"])?.text;
    expect(text?.endsWith("ok")).toBe(true);
    expect(text).not.toContain("def.ghi");
  });

  test("a tilde fence glued to a word opens its block", () => {
    expect(filtered("Log~~~\nERROR 42")).toEqual({
      report: { text: "Log", cut: false },
      fenceOpen: true,
    });
  });

  test("Four characters are a part", () => {
    expect(report("ends with s3cr", ["s3cret-value"])?.text).toBe("ends with");
  });

  test("Filtering comes before the cut", () => {
    const secret = "k".repeat(20);
    expect(report(`${"x".repeat(289)} ${secret} tail`, [secret])).toEqual({
      text: `${"x".repeat(289)} *** tail`,
      cut: false,
    });
  });

  test("Cut report is marked", () => {
    expect(report("x".repeat(400))).toEqual({ text: "x".repeat(300), cut: true });
  });

  test("The cut keeps whole characters", () => {
    expect(report(`${"x".repeat(299)}\u{1F600}`)).toEqual({ text: "x".repeat(299), cut: true });
  });

  test("Nothing left", () => {
    expect(filtered(`${F}\nERROR 42\n${F}`)).toEqual({ fenceOpen: false });
  });

  test("Nothing left of an open block still reports it", () => {
    expect(filtered(`${F}\nERROR 42`)).toEqual({ fenceOpen: true });
  });

  test("a secret holding a fence is masked before fences are read", () => {
    const secret = `ab\n${F}\ncd`;
    expect(filtered(`Key ${secret} end`, [secret])).toEqual({
      report: { text: "Key *** end", cut: false },
      fenceOpen: false,
    });
  });
});
